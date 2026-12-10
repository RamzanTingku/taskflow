import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { hasRole, type Role } from "@taskflow/shared";
import { PrismaService } from "../prisma/prisma.service";

/**
 * Role-based access control. Permissions are scoped to a workspace:
 * VIEWER reads, MEMBER edits tasks, ADMIN manages boards and members, OWNER everything.
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  async requireWorkspaceRole(userId: string, workspaceId: string, required: Role): Promise<Role> {
    const m = await this.prisma.membership.findUnique({
      where: { userId_workspaceId: { userId, workspaceId } },
    });
    if (!m) throw new NotFoundException("Workspace not found");
    if (!hasRole(m.role, required)) throw new ForbiddenException(`Requires ${required} role`);
    return m.role;
  }

  async requireBoardRole(userId: string, boardId: string, required: Role) {
    const board = await this.prisma.board.findUnique({ where: { id: boardId }, select: { workspaceId: true } });
    if (!board) throw new NotFoundException("Board not found");
    const role = await this.requireWorkspaceRole(userId, board.workspaceId, required);
    return { workspaceId: board.workspaceId, role };
  }

  async requireTaskRole(userId: string, taskId: string, required: Role) {
    const task = await this.prisma.task.findUnique({ where: { id: taskId }, select: { boardId: true } });
    if (!task) throw new NotFoundException("Task not found");
    return { boardId: task.boardId, ...(await this.requireBoardRole(userId, task.boardId, required)) };
  }
}
