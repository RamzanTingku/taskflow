import { Body, Controller, Get, NotFoundException, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { createWorkspaceSchema, inviteSchema, type MemberDTO, type WorkspaceDTO } from "@taskflow/shared";
import { z } from "zod";
import { AccessService } from "../common/access.service";
import { CurrentUser, type AuthUser } from "../common/auth.guard";
import { toUser } from "../common/mappers";
import { ZodPipe } from "../common/zod.pipe";
import { PrismaService } from "../prisma/prisma.service";

@ApiTags("workspaces")
@ApiBearerAuth()
@Controller("workspaces")
export class WorkspacesController {
  constructor(private readonly prisma: PrismaService, private readonly access: AccessService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser): Promise<WorkspaceDTO[]> {
    const ms = await this.prisma.membership.findMany({
      where: { userId: user.id },
      include: { workspace: true },
      orderBy: { workspace: { createdAt: "asc" } },
    });
    return ms.map((m) => ({ id: m.workspace.id, name: m.workspace.name, key: m.workspace.key, role: m.role }));
  }

  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createWorkspaceSchema)) body: z.infer<typeof createWorkspaceSchema>,
  ): Promise<WorkspaceDTO> {
    const ws = await this.prisma.workspace.create({
      data: { ...body, members: { create: { userId: user.id, role: "OWNER" } } },
    });
    return { id: ws.id, name: ws.name, key: ws.key, role: "OWNER" };
  }

  @Get(":id/members")
  async members(@CurrentUser() user: AuthUser, @Param("id") id: string): Promise<MemberDTO[]> {
    await this.access.requireWorkspaceRole(user.id, id, "VIEWER");
    const ms = await this.prisma.membership.findMany({ where: { workspaceId: id }, include: { user: true } });
    return ms.map((m) => ({ user: toUser(m.user), role: m.role }));
  }

  /** Adds an existing user to the workspace. Requires ADMIN. */
  @Post(":id/members")
  async invite(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body(new ZodPipe(inviteSchema)) body: z.infer<typeof inviteSchema>,
  ): Promise<MemberDTO> {
    await this.access.requireWorkspaceRole(user.id, id, "ADMIN");
    const invitee = await this.prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (!invitee) throw new NotFoundException("No user with that email");
    const m = await this.prisma.membership.upsert({
      where: { userId_workspaceId: { userId: invitee.id, workspaceId: id } },
      create: { userId: invitee.id, workspaceId: id, role: body.role },
      update: { role: body.role },
      include: { user: true },
    });
    return { user: toUser(m.user), role: m.role };
  }
}
