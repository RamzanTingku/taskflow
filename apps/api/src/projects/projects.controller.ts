import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  createColumnSchema,
  createProjectSchema,
  projectAccess,
  setProjectMemberSchema,
  updateProjectSchema,
  WS,
  type ColumnDTO,
  type ProjectDTO,
  type ProjectRole,
  type ProjectSummaryDTO,
} from "@taskflow/shared";
import { z } from "zod";
import { AccessService } from "../common/access.service";
import { CurrentUser, NoDemo, type AuthUser } from "../common/auth.guard";
import { taskInclude, toTask, toUser } from "../common/mappers";
import { ZodPipe } from "../common/zod.pipe";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";

const DEFAULT_COLUMNS = ["Backlog", "In progress", "Review", "Done"];
const COLORS = ["#e2431c", "#16140f", "#2f6b3a", "#1d4ed8", "#a16207", "#7c3aed"];

@ApiTags("projects")
@ApiBearerAuth()
@Controller()
export class ProjectsController {
  constructor(private readonly prisma: PrismaService, private readonly access: AccessService, private readonly rt: RealtimeGateway) {}

  /** Projects in an organisation that this user can see. */
  @Get("orgs/:orgId/projects")
  async list(@CurrentUser() u: AuthUser, @Param("orgId") orgId: string): Promise<ProjectSummaryDTO[]> {
    const orgRole = await this.access.requireOrg(u.id, orgId, "VIEWER");
    const projects = await this.prisma.project.findMany({
      where: { orgId },
      orderBy: { createdAt: "asc" },
      include: {
        members: { where: { userId: u.id } },
        columns: { orderBy: { position: "desc" }, take: 1, select: { id: true } },
        _count: { select: { tasks: true } },
      },
    });
    const out: ProjectSummaryDTO[] = [];
    for (const p of projects) {
      const access = projectAccess(orgRole, p.visibility, p.members[0]?.role ?? null);
      if (!access.canView) continue;
      const done = p.columns[0] ? await this.prisma.task.count({ where: { columnId: p.columns[0].id } }) : 0;
      out.push({ id: p.id, orgId, name: p.name, key: p.key, color: p.color, visibility: p.visibility, taskCount: p._count.tasks, doneCount: done, access });
    }
    return out;
  }

  @Post("orgs/:orgId/projects")
  async create(
    @CurrentUser() u: AuthUser,
    @Param("orgId") orgId: string,
    @Body(new ZodPipe(createProjectSchema)) b: z.infer<typeof createProjectSchema>,
  ): Promise<ProjectSummaryDTO> {
    const orgRole = await this.access.requireOrg(u.id, orgId, "ADMIN");
    const count = await this.prisma.project.count({ where: { orgId } });
    const p = await this.prisma.project.create({
      data: {
        orgId,
        name: b.name,
        key: b.key,
        visibility: b.visibility,
        color: b.color ?? COLORS[count % COLORS.length]!,
        columns: { create: DEFAULT_COLUMNS.map((name, i) => ({ name, position: (i + 1) * 1024 })) },
        members: { create: { userId: u.id, role: "EDITOR" } },
      },
    });
    return { id: p.id, orgId, name: p.name, key: p.key, color: p.color, visibility: p.visibility, taskCount: 0, doneCount: 0, access: projectAccess(orgRole, p.visibility, "EDITOR") };
  }

  @Get("projects/:id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string): Promise<ProjectDTO> {
    const { orgRole, access } = await this.access.requireProject(u.id, id, "view");
    const p = await this.prisma.project.findUniqueOrThrow({
      where: { id },
      include: { org: true, columns: { orderBy: { position: "asc" } }, tasks: { orderBy: { position: "asc" }, include: taskInclude } },
    });
    const audience = await this.access.projectAudience(id);
    return {
      id: p.id,
      orgId: p.orgId,
      name: p.name,
      key: p.key,
      color: p.color,
      visibility: p.visibility,
      access,
      org: { id: p.org.id, name: p.org.name, role: orgRole },
      columns: p.columns.map((c) => ({ id: c.id, name: c.name, position: c.position, wipLimit: c.wipLimit })),
      tasks: p.tasks.map(toTask),
      members: audience.map((m) => ({ user: toUser(m.user), orgRole: m.orgRole, projectRole: m.projectRole })),
    };
  }

  @Patch("projects/:id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body(new ZodPipe(updateProjectSchema)) b: z.infer<typeof updateProjectSchema>) {
    await this.access.requireProject(u.id, id, "manage");
    const p = await this.prisma.project.update({ where: { id }, data: b });
    // Visibility may have changed: tell everyone in the org to refetch their access.
    const members = await this.prisma.orgMember.findMany({ where: { orgId: p.orgId } });
    for (const m of members) this.rt.toUser(m.userId, WS.ACCESS_CHANGED, { projectId: id });
    if (b.visibility === "PRIVATE") {
      const audience = new Set((await this.access.projectAudience(id)).map((a) => a.user.id));
      for (const m of members) if (!audience.has(m.userId)) await this.rt.revokeProjects(m.userId, [id]);
    }
    return { id: p.id, name: p.name, key: p.key, color: p.color, visibility: p.visibility };
  }

  @Delete("projects/:id")
  @NoDemo()
  @HttpCode(204)
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.access.requireProject(u.id, id, "manage");
    await this.prisma.project.delete({ where: { id } });
    this.rt.toProject(id, WS.ACCESS_CHANGED, { projectId: id, deleted: true });
  }

  /** Adds, changes or (with role null) removes an explicit project member. */
  @Post("projects/:id/members")
  @HttpCode(200)
  async setMember(
    @CurrentUser() u: AuthUser,
    @Param("id") id: string,
    @Body(new ZodPipe(setProjectMemberSchema)) b: { userId: string; role: ProjectRole | null },
  ) {
    const { project } = await this.access.requireProject(u.id, id, "manage");
    if (!(await this.access.orgRole(b.userId, project.orgId))) throw new NotFoundException("Not in this organisation");
    if (b.role) {
      await this.prisma.projectMember.upsert({
        where: { userId_projectId: { userId: b.userId, projectId: id } },
        create: { userId: b.userId, projectId: id, role: b.role },
        update: { role: b.role },
      });
    } else {
      await this.prisma.projectMember.deleteMany({ where: { userId: b.userId, projectId: id } });
      if (!(await this.access.project(b.userId, id))) await this.rt.revokeProjects(b.userId, [id]);
    }
    this.rt.toUser(b.userId, WS.ACCESS_CHANGED, { projectId: id });
    return (await this.get(u, id)).members;
  }

  @Post("projects/:id/columns")
  async addColumn(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body(new ZodPipe(createColumnSchema)) b: z.infer<typeof createColumnSchema>): Promise<ColumnDTO> {
    await this.access.requireProject(u.id, id, "manage");
    const last = await this.prisma.column.findFirst({ where: { projectId: id }, orderBy: { position: "desc" } });
    const c = await this.prisma.column.create({ data: { projectId: id, name: b.name, wipLimit: b.wipLimit ?? null, position: (last?.position ?? 0) + 1024 } });
    const dto = { id: c.id, name: c.name, position: c.position, wipLimit: c.wipLimit };
    this.rt.toProject(id, WS.COLUMN_CREATED, dto);
    return dto;
  }
}
