import { Injectable, NotFoundException } from "@nestjs/common";
import {
  positionBetween,
  WS,
  type CreateTaskInput,
  type MoveTaskInput,
  type TaskDTO,
  type UpdateTaskInput,
} from "@taskflow/shared";
import { AccessService } from "../common/access.service";
import { taskInclude, toTask } from "../common/mappers";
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
  ) {}

  async create(userId: string, boardId: string, input: CreateTaskInput): Promise<TaskDTO> {
    const { workspaceId } = await this.access.requireBoardRole(userId, boardId, "MEMBER");
    const column = await this.prisma.column.findFirst({ where: { id: input.columnId, boardId } });
    if (!column) throw new NotFoundException("Column not found on this board");

    const task = await this.prisma.$transaction(async (tx) => {
      // Atomic per-workspace ticket counter → TF-001, TF-002, …
      const ws = await tx.workspace.update({ where: { id: workspaceId }, data: { taskCounter: { increment: 1 } } });
      const last = await tx.task.findFirst({ where: { columnId: column.id }, orderBy: { position: "desc" } });
      return tx.task.create({
        data: {
          number: ws.taskCounter,
          boardId,
          columnId: column.id,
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
    this.rt.toBoard(boardId, WS.TASK_CREATED, dto);
    if (task.assigneeId && task.assigneeId !== userId) {
      void this.notify.taskAssigned(task.assigneeId, dto);
    }
    return dto;
  }

  async update(userId: string, taskId: string, input: UpdateTaskInput): Promise<TaskDTO> {
    const { boardId } = await this.access.requireTaskRole(userId, taskId, "MEMBER");
    const before = await this.prisma.task.findUniqueOrThrow({ where: { id: taskId } });
    const task = await this.prisma.task.update({
      where: { id: taskId },
      data: {
        ...input,
        dueDate: input.dueDate === undefined ? undefined : input.dueDate ? new Date(input.dueDate) : null,
      },
      include: taskInclude,
    });
    const dto = toTask(task);
    this.rt.toBoard(boardId, WS.TASK_UPDATED, dto);
    if (task.assigneeId && task.assigneeId !== before.assigneeId && task.assigneeId !== userId) {
      void this.notify.taskAssigned(task.assigneeId, dto);
    }
    return dto;
  }

  /** Moves a task to a column, directly after `afterTaskId` (or to the top). */
  async move(userId: string, taskId: string, input: MoveTaskInput): Promise<TaskDTO> {
    const { boardId } = await this.access.requireTaskRole(userId, taskId, "MEMBER");
    const column = await this.prisma.column.findFirst({ where: { id: input.columnId, boardId } });
    if (!column) throw new NotFoundException("Column not found on this board");

    let before: number | null = null;
    let after: number | null = null;
    if (input.afterTaskId) {
      const anchor = await this.prisma.task.findFirst({ where: { id: input.afterTaskId, columnId: column.id } });
      if (!anchor) throw new NotFoundException("Anchor task not in column");
      before = anchor.position;
      const next = await this.prisma.task.findFirst({
        where: { columnId: column.id, position: { gt: anchor.position }, id: { not: taskId } },
        orderBy: { position: "asc" },
      });
      after = next?.position ?? null;
    } else {
      const first = await this.prisma.task.findFirst({
        where: { columnId: column.id, id: { not: taskId } },
        orderBy: { position: "asc" },
      });
      after = first?.position ?? null;
    }

    let position = positionBetween(before, after);
    // Floats eventually run out of room between neighbours: renumber the column.
    if (before !== null && after !== null && after - before < 1e-6) {
      await this.rebalance(column.id);
      return this.move(userId, taskId, input);
    }

    const task = await this.prisma.task.update({
      where: { id: taskId },
      data: { columnId: column.id, position },
      include: taskInclude,
    });
    const dto = toTask(task);
    this.rt.toBoard(boardId, WS.TASK_MOVED, dto);
    return dto;
  }

  async remove(userId: string, taskId: string) {
    const { boardId } = await this.access.requireTaskRole(userId, taskId, "MEMBER");
    await this.prisma.task.delete({ where: { id: taskId } });
    this.rt.toBoard(boardId, WS.TASK_DELETED, { id: taskId });
  }

  private async rebalance(columnId: string) {
    const tasks = await this.prisma.task.findMany({ where: { columnId }, orderBy: { position: "asc" } });
    await this.prisma.$transaction(
      tasks.map((t, i) => this.prisma.task.update({ where: { id: t.id }, data: { position: (i + 1) * 1024 } })),
    );
  }
}
