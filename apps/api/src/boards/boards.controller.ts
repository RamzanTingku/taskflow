import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  createBoardSchema,
  createColumnSchema,
  WS,
  type BoardDTO,
  type BoardSummaryDTO,
  type ColumnDTO,
} from "@taskflow/shared";
import { z } from "zod";
import { AccessService } from "../common/access.service";
import { CurrentUser, type AuthUser } from "../common/auth.guard";
import { taskInclude, toTask, toUser } from "../common/mappers";
import { ZodPipe } from "../common/zod.pipe";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";

const DEFAULT_COLUMNS = ["Backlog", "In progress", "Review", "Done"];

@ApiTags("boards")
@ApiBearerAuth()
@Controller()
export class BoardsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly rt: RealtimeGateway,
  ) {}

  @Get("workspaces/:id/boards")
  async list(@CurrentUser() user: AuthUser, @Param("id") id: string): Promise<BoardSummaryDTO[]> {
    await this.access.requireWorkspaceRole(user.id, id, "VIEWER");
    const boards = await this.prisma.board.findMany({
      where: { workspaceId: id },
      orderBy: { createdAt: "asc" },
      include: { columns: { orderBy: { position: "desc" }, take: 1, select: { id: true } }, _count: { select: { tasks: true } } },
    });
    return Promise.all(
      boards.map(async (b) => ({
        id: b.id,
        name: b.name,
        workspaceId: b.workspaceId,
        taskCount: b._count.tasks,
        // The right-most column counts as "done".
        doneCount: b.columns[0] ? await this.prisma.task.count({ where: { columnId: b.columns[0].id } }) : 0,
      })),
    );
  }

  @Post("workspaces/:id/boards")
  async create(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body(new ZodPipe(createBoardSchema)) body: z.infer<typeof createBoardSchema>,
  ): Promise<BoardSummaryDTO> {
    await this.access.requireWorkspaceRole(user.id, id, "ADMIN");
    const b = await this.prisma.board.create({
      data: {
        name: body.name,
        workspaceId: id,
        columns: { create: DEFAULT_COLUMNS.map((name, i) => ({ name, position: (i + 1) * 1024 })) },
      },
    });
    return { id: b.id, name: b.name, workspaceId: id, taskCount: 0, doneCount: 0 };
  }

  @Get("boards/:id")
  async get(@CurrentUser() user: AuthUser, @Param("id") id: string): Promise<BoardDTO> {
    const { role } = await this.access.requireBoardRole(user.id, id, "VIEWER");
    const b = await this.prisma.board.findUniqueOrThrow({
      where: { id },
      include: {
        workspace: { include: { members: { include: { user: true } } } },
        columns: { orderBy: { position: "asc" } },
        tasks: { orderBy: { position: "asc" }, include: taskInclude },
      },
    });
    return {
      id: b.id,
      name: b.name,
      workspace: { id: b.workspace.id, name: b.workspace.name, key: b.workspace.key, role },
      columns: b.columns.map((c) => ({ id: c.id, name: c.name, position: c.position, wipLimit: c.wipLimit })),
      tasks: b.tasks.map(toTask),
      members: b.workspace.members.map((m) => ({ user: toUser(m.user), role: m.role })),
    };
  }

  @Post("boards/:id/columns")
  async addColumn(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body(new ZodPipe(createColumnSchema)) body: z.infer<typeof createColumnSchema>,
  ): Promise<ColumnDTO> {
    await this.access.requireBoardRole(user.id, id, "ADMIN");
    const last = await this.prisma.column.findFirst({ where: { boardId: id }, orderBy: { position: "desc" } });
    const c = await this.prisma.column.create({
      data: { boardId: id, name: body.name, wipLimit: body.wipLimit ?? null, position: (last?.position ?? 0) + 1024 },
    });
    const dto = { id: c.id, name: c.name, position: c.position, wipLimit: c.wipLimit };
    this.rt.toBoard(id, WS.COLUMN_CREATED, dto);
    return dto;
  }
}
