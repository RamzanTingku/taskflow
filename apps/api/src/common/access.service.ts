import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { hasOrgRole, projectAccess, type OrgRole, type ProjectAccess } from "@taskflow/shared";
import type { Project } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export type Need = "view" | "edit" | "manage";
const KEY: Record<Need, keyof ProjectAccess> = { view: "canView", edit: "canEdit", manage: "canManage" };

export interface ProjectContext {
  project: Project;
  orgRole: OrgRole;
  access: ProjectAccess;
}

/**
 * Enforces the access policy from @taskflow/shared (projectAccess) on every request.
 * Not-found and not-allowed-to-see both answer 404, so private projects don't leak their existence.
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  async orgRole(userId: string, orgId: string): Promise<OrgRole | null> {
    const m = await this.prisma.orgMember.findUnique({ where: { userId_orgId: { userId, orgId } } });
    return m?.role ?? null;
  }

  async requireOrg(userId: string, orgId: string, required: OrgRole): Promise<OrgRole> {
    const role = await this.orgRole(userId, orgId);
    if (!role) throw new NotFoundException("Organisation not found");
    if (!hasOrgRole(role, required)) throw new ForbiddenException(`Requires ${required} role`);
    return role;
  }

  async project(userId: string, projectId: string): Promise<ProjectContext | null> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { members: { where: { userId } }, org: { include: { members: { where: { userId } } } } },
    });
    if (!project) return null;
    const orgRole = project.org.members[0]?.role ?? null;
    const access = projectAccess(orgRole, project.visibility, project.members[0]?.role ?? null);
    if (!orgRole || !access.canView) return null;
    const { members: _m, org: _o, ...bare } = project;
    return { project: bare, orgRole, access };
  }

  async requireProject(userId: string, projectId: string, need: Need): Promise<ProjectContext> {
    const ctx = await this.project(userId, projectId);
    if (!ctx) throw new NotFoundException("Project not found");
    if (!ctx.access[KEY[need]]) {
      throw new ForbiddenException(need === "manage" ? "Only org admins can manage projects" : "You have read-only access");
    }
    return ctx;
  }

  async requireTask(userId: string, taskId: string, need: Need) {
    const task = await this.prisma.task.findUnique({ where: { id: taskId }, select: { projectId: true } });
    if (!task) throw new NotFoundException("Ticket not found");
    return this.requireProject(userId, task.projectId, need);
  }

  /** Users who can see a project: candidates for assignment, mentions and notifications. */
  async projectAudience(projectId: string) {
    const p = await this.prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      include: {
        members: true,
        org: { include: { members: { include: { user: true } } } },
      },
    });
    return p.org.members
      .map((m) => {
        const pm = p.members.find((x) => x.userId === m.userId) ?? null;
        return { user: m.user, orgRole: m.role, projectRole: pm?.role ?? null, access: projectAccess(m.role, p.visibility, pm?.role ?? null) };
      })
      .filter((m) => m.access.canView);
  }
}
