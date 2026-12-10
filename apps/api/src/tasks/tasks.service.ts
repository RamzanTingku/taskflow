import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  extractMentions,
  positionBetween,
  ticketRef,
  WS,
  type CommentDTO,
  type CreateTaskInput,
  type MoveTaskInput,
  type TaskDetailDTO,
  type TaskDTO,
  type UpdateTaskInput,
} from "@taskflow/shared";
import { AccessService } from "../common/access.service";
import { initials, taskInclude, toTask, toUser, userSelect } from "../common/mappers";
import { AttachmentsService } from "../attachments/attachments.service";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly rt: RealtimeGateway,
    private readonly notify: NotificationsService,
    private readonly attachments: AttachmentsService,
  ) {}

  async detail(userId: string, taskId: string): Promise<TaskDetailDTO> {
    await this.access.requireTask(userId, taskId, "view");
    const t = await this.prisma.task.findUniqueOrThrow({
      where: { id: taskId },
      include: { ...taskInclude, comments: { orderBy: { createdAt: "asc" }, include: { author: { select: userSelect } } } },
    });
    return {
      ...toTask(t),
      comments: t.comments.map((c) => ({ id: c.id, taskId, author: toUser(c.author), body: c.body, createdAt: c.createdAt.toISOString() })),
      attachments: await this.attachments.list(taskId),
    };
  }

  async create(userId: string, projectId: string, input: CreateTaskInput): Promise<TaskDTO> {
    const { project } = await this.access.requireProject(userId, projectId, "edit");
    const column = await this.prisma.column.findFirst({ where: { id: input.columnId, projectId } });
    if (!column) throw new NotFoundException("Column not found in this project");
    if (input.assigneeId) await this.assertAssignable(projectId, input.assigneeId);

    const task = await this.prisma.$transaction(async (tx) => {
      // Atomic per-project ticket counter → ATL-001, ATL-002, …
      const p = await tx.project.update({ where: { id: projectId }, data: { taskCounter: { increment: 1 } } });
      const last = await tx.task.findFirst({ where: { columnId: column.id }, orderBy: { position: "desc" } });
      return tx.task.create({
        data: {
          number: p.taskCounter,
          projectId,
          columnId: column.id,
          creatorId: userId,
          title: input.title,
          description: input.description ?? "",
          priority: input.priority ?? "MEDIUM",
          assigneeId: input.assigneeId ?? null,
          dueDate: input.dueDate ? new Date(input.dueDate) : null,
          labels: input.labels ?? [],
          position: positionBetween(last?.position ?? null, null),
        },
        include: taskInclude,
      });
    });
    const dto = toTask(task);
    this.rt.toProject(projectId, WS.TASK_CREATED, dto);
    if (task.assigneeId) await this.notifyAssigned(userId, project.key, projectId, dto);
    return dto;
  }

  async update(userId: string, taskId: string, input: UpdateTaskInput): Promise<TaskDTO> {
    const { project } = await this.access.requireTask(userId, taskId, "edit");
    if (input.assigneeId) await this.assertAssignable(project.id, input.assigneeId);
    const before = await this.prisma.task.findUniqueOrThrow({ where: { id: taskId } });
    const task = await this.prisma.task.update({
      where: { id: taskId },
      data: { ...input, dueDate: input.dueDate === undefined ? undefined : input.dueDate ? new Date(input.dueDate) : null },
      include: taskInclude,
    });
    const dto = toTask(task);
    this.rt.toProject(project.id, WS.TASK_UPDATED, dto);
    if (task.assigneeId && task.assigneeId !== before.assigneeId) await this.notifyAssigned(userId, project.key, project.id, dto);
    return dto;
  }

  /** Moves a ticket to a column, directly after `afterTaskId` (or to the top). */
  async move(userId: string, taskId: string, input: MoveTaskInput, depth = 0): Promise<TaskDTO> {
    const { project } = await this.access.requireTask(userId, taskId, "edit");
    const column = await this.prisma.column.findFirst({ where: { id: input.columnId, projectId: project.id } });
    if (!column) throw new NotFoundException("Column not found in this project");
    const before = await this.prisma.task.findUniqueOrThrow({ where: { id: taskId } });

    let prev: number | null = null;
    let next: number | null = null;
    if (input.afterTaskId) {
      const anchor = await this.prisma.task.findFirst({ where: { id: input.afterTaskId, columnId: column.id } });
      if (!anchor) throw new NotFoundException("Anchor ticket not in column");
      prev = anchor.position;
      const n = await this.prisma.task.findFirst({
        where: { columnId: column.id, position: { gt: anchor.position }, id: { not: taskId } },
        orderBy: { position: "asc" },
      });
      next = n?.position ?? null;
    } else {
      const first = await this.prisma.task.findFirst({ where: { columnId: column.id, id: { not: taskId } }, orderBy: { position: "asc" } });
      next = first?.position ?? null;
    }
    // Floats eventually run out of room between neighbours: renumber the column once.
    if (prev !== null && next !== null && next - prev < 1e-6 && depth === 0) {
      await this.rebalance(column.id);
      return this.move(userId, taskId, input, 1);
    }
    const task = await this.prisma.task.update({
      where: { id: taskId },
      data: { columnId: column.id, position: positionBetween(prev, next) },
      include: taskInclude,
    });
    const dto = toTask(task);
    this.rt.toProject(project.id, WS.TASK_MOVED, dto);

    // Tell the assignee when someone else moves their ticket to another column.
    if (before.columnId !== column.id && task.assigneeId) {
      const actor = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
      await this.notify.send([task.assigneeId], {
        type: "MOVED",
        actorId: userId,
        title: `${actor.name.split(" ")[0]} moved ${ticketRef(project.key, task.number)} to ${column.name}`,
        body: task.title,
        projectId: project.id,
        taskId,
      });
    }
    return dto;
  }

  async remove(userId: string, taskId: string) {
    const { project } = await this.access.requireTask(userId, taskId, "edit");
    const files = await this.prisma.attachment.findMany({ where: { taskId } });
    await this.prisma.task.delete({ where: { id: taskId } });
    for (const f of files) void this.attachments.remove(userId, f.id).catch(() => {});
    this.rt.toProject(project.id, WS.TASK_DELETED, { id: taskId });
  }

  /** Adds a comment; @first-name or @initials mentions notify those people, others on the ticket get COMMENTED. */
  async comment(userId: string, taskId: string, body: string): Promise<CommentDTO> {
    const { project } = await this.access.requireTask(userId, taskId, "edit");
    const c = await this.prisma.comment.create({ data: { taskId, authorId: userId, body }, include: { author: { select: userSelect } } });
    const dto: CommentDTO = { id: c.id, taskId, author: toUser(c.author), body: c.body, createdAt: c.createdAt.toISOString() };
    this.rt.toProject(project.id, WS.COMMENT_CREATED, dto);
    const task = await this.prisma.task.findUniqueOrThrow({ where: { id: taskId }, include: taskInclude });
    this.rt.toProject(project.id, WS.TASK_UPDATED, toTask(task));

    const ref = ticketRef(project.key, task.number);
    const handles = new Set(extractMentions(body));
    const audience = await this.access.projectAudience(project.id);
    const mentioned = audience
      .filter((a) => handles.has(a.user.name.split(" ")[0]!.toLowerCase()) || handles.has(initials(a.user.name).toLowerCase()))
      .map((a) => a.user.id);
    const first = dto.author.name.split(" ")[0];
    const snippet = body.length > 120 ? `${body.slice(0, 117)}…` : body;
    await this.notify.send(mentioned, { type: "MENTIONED", actorId: userId, title: `${first} mentioned you on ${ref}`, body: snippet, projectId: project.id, taskId });
    const others = [task.assigneeId, task.creatorId].filter((id): id is string => !!id && !mentioned.includes(id));
    await this.notify.send(others, { type: "COMMENTED", actorId: userId, title: `${first} commented on ${ref}`, body: snippet, projectId: project.id, taskId });
    return dto;
  }

  private async assertAssignable(projectId: string, userId: string) {
    const audience = await this.access.projectAudience(projectId);
    if (!audience.some((a) => a.user.id === userId)) throw new BadRequestException("That person can't see this project");
  }

  private async notifyAssigned(actorId: string, key: string, projectId: string, t: TaskDTO) {
    const actor = await this.prisma.user.findUniqueOrThrow({ where: { id: actorId } });
    await this.notify.send([t.assignee!.id], {
      type: "ASSIGNED",
      actorId,
      title: `${actor.name.split(" ")[0]} assigned ${ticketRef(key, t.number)} to you`,
      body: t.title,
      projectId,
      taskId: t.id,
    });
  }

  private async rebalance(columnId: string) {
    const tasks = await this.prisma.task.findMany({ where: { columnId }, orderBy: { position: "asc" } });
    await this.prisma.$transaction(tasks.map((t, i) => this.prisma.task.update({ where: { id: t.id }, data: { position: (i + 1) * 1024 } })));
  }
}
