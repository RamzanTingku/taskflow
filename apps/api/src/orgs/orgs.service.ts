import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { WS, type InviteDTO, type MemberDTO, type OrgDTO, type OrgRole } from "@taskflow/shared";
import { createHash, randomBytes } from "node:crypto";
import { isDemo } from "../common/auth.guard";
import { slugify, toUser } from "../common/mappers";
import { MailService } from "../mail/mail.service";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";

const INVITE_DAYS = 7;
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const webUrl = () => (process.env.WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");

@Injectable()
export class OrgsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly notify: NotificationsService,
    private readonly rt: RealtimeGateway,
  ) {}

  async list(userId: string): Promise<OrgDTO[]> {
    const ms = await this.prisma.orgMember.findMany({
      where: { userId },
      include: { org: { include: { _count: { select: { members: true } } } } },
      orderBy: { joinedAt: "asc" },
    });
    return ms.map((m) => ({ id: m.org.id, name: m.org.name, slug: m.org.slug, role: m.role, memberCount: m.org._count.members }));
  }

  /** New organisation with the creator as OWNER and, optionally, a starter project. */
  async createOrg(userId: string, name: string, withStarter = false): Promise<OrgDTO> {
    let slug = slugify(name);
    if (await this.prisma.organization.findUnique({ where: { slug } })) slug = `${slug}-${randomBytes(2).toString("hex")}`;
    const org = await this.prisma.organization.create({
      data: {
        name,
        slug,
        members: { create: { userId, role: "OWNER" } },
        ...(withStarter && {
          projects: {
            create: {
              name: "First project",
              key: "TF",
              columns: { create: ["Backlog", "In progress", "Review", "Done"].map((n, i) => ({ name: n, position: (i + 1) * 1024 })) },
            },
          },
        }),
      },
    });
    return { id: org.id, name: org.name, slug: org.slug, role: "OWNER", memberCount: 1 };
  }

  async members(orgId: string): Promise<MemberDTO[]> {
    const ms = await this.prisma.orgMember.findMany({ where: { orgId }, include: { user: true }, orderBy: { joinedAt: "asc" } });
    return ms.map((m) => ({ user: toUser(m.user), role: m.role }));
  }

  /**
   * Changes a member's role. Rules: only an OWNER can grant or remove OWNER, and an
   * organisation always keeps at least one OWNER.
   */
  async setRole(actorRole: OrgRole, orgId: string, userId: string, role: OrgRole): Promise<MemberDTO> {
    const m = await this.prisma.orgMember.findUnique({ where: { userId_orgId: { userId, orgId } } });
    if (!m) throw new NotFoundException("Not a member");
    if ((role === "OWNER" || m.role === "OWNER") && actorRole !== "OWNER") throw new ForbiddenException("Only owners can change owners");
    if (m.role === "OWNER" && role !== "OWNER") await this.ensureAnotherOwner(orgId, userId);
    const updated = await this.prisma.orgMember.update({ where: { userId_orgId: { userId, orgId } }, data: { role }, include: { user: true } });
    this.rt.toUser(userId, WS.ACCESS_CHANGED, { orgId });
    return { user: toUser(updated.user), role: updated.role };
  }

  async remove(actorRole: OrgRole, orgId: string, userId: string) {
    const m = await this.prisma.orgMember.findUnique({ where: { userId_orgId: { userId, orgId } } });
    if (!m) return;
    if (m.role === "OWNER" && actorRole !== "OWNER") throw new ForbiddenException("Only owners can remove owners");
    if (m.role === "OWNER") await this.ensureAnotherOwner(orgId, userId);
    const projects = await this.prisma.project.findMany({ where: { orgId }, select: { id: true } });
    await this.prisma.$transaction([
      this.prisma.projectMember.deleteMany({ where: { userId, projectId: { in: projects.map((p) => p.id) } } }),
      this.prisma.orgMember.delete({ where: { userId_orgId: { userId, orgId } } }),
    ]);
    // Cut live access immediately: kick their sockets out of this org's project rooms.
    await this.rt.revokeProjects(userId, projects.map((p) => p.id));
    this.rt.toUser(userId, WS.ACCESS_CHANGED, { orgId });
  }

  private async ensureAnotherOwner(orgId: string, userId: string) {
    const owners = await this.prisma.orgMember.count({ where: { orgId, role: "OWNER", userId: { not: userId } } });
    if (owners === 0) throw new BadRequestException("An organisation needs at least one owner");
  }

  // ---------- Invites ----------
  async listInvites(orgId: string): Promise<InviteDTO[]> {
    const invites = await this.prisma.invite.findMany({
      where: { orgId, acceptedAt: null, expiresAt: { gt: new Date() } },
      include: { invitedBy: true },
      orderBy: { createdAt: "desc" },
    });
    return invites.map((i) => this.toInvite(i, i.invitedBy.name));
  }

  async invite(actorId: string, actorRole: OrgRole, orgId: string, email: string, role: OrgRole): Promise<InviteDTO> {
    if (role === "OWNER") throw new BadRequestException("Invite as admin, then promote");
    if (role === "ADMIN" && actorRole !== "OWNER") throw new ForbiddenException("Only owners can invite admins");
    email = email.toLowerCase();
    const actor = await this.prisma.user.findUniqueOrThrow({ where: { id: actorId } });
    // Invites send email on our behalf: only from people who proved their own address.
    // (Without SMTP nothing is emailed, links are shared by hand, so there's nothing to abuse.)
    if (this.mail.enabled && !actor.emailVerifiedAt && !isDemo(actor)) throw new ForbiddenException("Confirm your email address before inviting people");
    const existing = await this.prisma.user.findUnique({ where: { email }, include: { orgs: { where: { orgId } } } });
    if (existing?.orgs.length) throw new ConflictException("Already a member");

    const token = randomBytes(24).toString("base64url");
    await this.prisma.invite.deleteMany({ where: { orgId, email, acceptedAt: null } });
    const invite = await this.prisma.invite.create({
      data: { orgId, email, role, invitedById: actorId, tokenHash: hash(token), expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) },
      include: { org: true, invitedBy: true },
    });
    const link = `${webUrl()}/invite/${token}`;
    // The shared demo account is public, so it never emails strangers: the link is shown in the app instead.
    if (!isDemo(actor)) await this.mail.send(
      email,
      `${invite.invitedBy.name} invited you to ${invite.org.name} on TaskFlow`,
      `${invite.invitedBy.name} invited you to join ${invite.org.name} as ${role.toLowerCase()}.\n\nAccept: ${link}\n\nThe link expires in ${INVITE_DAYS} days.`,
    );
    // Someone who already has an account also gets an in-app + push notification.
    if (existing && !isDemo(actor)) {
      await this.notify.send([existing.id], {
        type: "INVITED",
        actorId,
        title: `Invitation to ${invite.org.name}`,
        body: `${invite.invitedBy.name} invited you as ${role.toLowerCase()}. Open to accept.`,
        url: `/invite/${token}`,
      });
    }
    return { ...this.toInvite(invite, invite.invitedBy.name), link };
  }

  async revokeInvite(orgId: string, inviteId: string) {
    await this.prisma.invite.deleteMany({ where: { id: inviteId, orgId } });
  }

  /** Public preview for the accept page. */
  async previewInvite(token: string) {
    const i = await this.prisma.invite.findUnique({ where: { tokenHash: hash(token) }, include: { org: true, invitedBy: true } });
    if (!i || i.acceptedAt || i.expiresAt < new Date()) throw new NotFoundException("This invite has expired or was already used");
    return { orgName: i.org.name, email: i.email, role: i.role, invitedBy: i.invitedBy.name };
  }

  async acceptInvite(userId: string, email: string, token: string) {
    const i = await this.prisma.invite.findUnique({ where: { tokenHash: hash(token) } });
    if (!i || i.acceptedAt || i.expiresAt < new Date()) throw new NotFoundException("This invite has expired or was already used");
    if (i.email !== email.toLowerCase()) throw new ForbiddenException(`This invite is for ${i.email}`);
    await this.join(userId, i.id, i.orgId, i.role);
    // Opening the emailed link proves the address.
    await this.prisma.user.updateMany({ where: { id: userId, emailVerifiedAt: null }, data: { emailVerifiedAt: new Date() } });
    return { orgId: i.orgId };
  }

  /** The open invite behind a link, if it was sent to this email. Holding the link proves the inbox. */
  async inviteFor(token: string, email: string) {
    return this.prisma.invite.findFirst({
      where: { tokenHash: hash(token), email: email.toLowerCase(), acceptedAt: null, expiresAt: { gt: new Date() } },
    });
  }

  /**
   * Accepts open invites for this person. Matching by email alone is only allowed once the
   * email is verified; otherwise anyone could sign up with an invited address and walk in.
   * An invite link (token) sent to this email is accepted either way.
   */
  async acceptPendingInvites(userId: string, email: string, opts: { token?: string; verified: boolean }): Promise<number> {
    email = email.toLowerCase();
    const or = [...(opts.verified ? [{ email }] : []), ...(opts.token ? [{ tokenHash: hash(opts.token), email }] : [])];
    if (!or.length) return 0;
    const invites = await this.prisma.invite.findMany({ where: { acceptedAt: null, expiresAt: { gt: new Date() }, OR: or } });
    for (const i of invites) await this.join(userId, i.id, i.orgId, i.role);
    return invites.length;
  }

  private async join(userId: string, inviteId: string, orgId: string, role: OrgRole) {
    await this.prisma.$transaction([
      this.prisma.orgMember.upsert({ where: { userId_orgId: { userId, orgId } }, create: { userId, orgId, role }, update: {} }),
      this.prisma.invite.update({ where: { id: inviteId }, data: { acceptedAt: new Date() } }),
    ]);
  }

  private toInvite(i: { id: string; email: string; role: OrgRole; createdAt: Date; expiresAt: Date }, by: string): InviteDTO {
    return { id: i.id, email: i.email, role: i.role, createdAt: i.createdAt.toISOString(), expiresAt: i.expiresAt.toISOString(), invitedBy: by };
  }
}
