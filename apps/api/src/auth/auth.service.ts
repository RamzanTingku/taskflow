import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { AuthTokenKind, User } from "@prisma/client";
import { deviceLabel, type AuthResponse, type AuthTokens, type LoginInput, type MeDTO, type RegisterInput, type SessionDTO } from "@taskflow/shared";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { DEMO_EMAIL } from "../common/auth.guard";
import { toMe } from "../common/mappers";
import { MailService } from "../mail/mail.service";
import { OrgsService } from "../orgs/orgs.service";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { verifyGoogleIdToken } from "./google";
import { familyOf, hashToken, newRefreshToken } from "./tokens";

export { DEMO_EMAIL };

const VERIFY_HOURS = 48;
const RESET_MINUTES = 60;
/** Compared against when an email is unknown, so response time doesn't reveal which accounts exist. */
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);
const webUrl = () => (process.env.WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");

@Injectable()
export class AuthService {
  private readonly log = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly orgs: OrgsService,
    private readonly mail: MailService,
    private readonly rt: RealtimeGateway,
  ) {}

  // ---------------------------------------------------------------- sign in / up

  /**
   * Email + password sign-up. A valid invite link for this email proves ownership of the
   * address, so it verifies the email and joins that organisation. Otherwise the person gets
   * their own organisation and a verification email.
   */
  async register(input: RegisterInput, ua?: string): Promise<AuthResponse> {
    const email = input.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException(existing.googleId && !existing.passwordHash ? "This email uses Google sign-in" : "Email already registered");
    }
    const invited = input.inviteToken ? await this.orgs.inviteFor(input.inviteToken, email) : null;
    let user = await this.prisma.user.create({
      data: { email, name: input.name, passwordHash: await bcrypt.hash(input.password, 10), emailVerifiedAt: invited ? new Date() : null },
    });
    const joined = invited ? await this.orgs.acceptPendingInvites(user.id, email, { token: input.inviteToken, verified: true }) : 0;
    if (joined === 0 || input.orgName) await this.orgs.createOrg(user.id, input.orgName ?? `${input.name.split(" ")[0]}'s team`, true);
    if (!user.emailVerifiedAt) await this.sendVerification(user);
    user = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    return { user: toMe(user), ...(await this.issue(user, undefined, ua)) };
  }

  async login(input: LoginInput, ua?: string): Promise<AuthResponse> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
    const ok = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);
    if (user && !user.passwordHash && user.googleId) throw new UnauthorizedException("This account uses Google sign-in");
    if (!user?.passwordHash || !ok) throw new UnauthorizedException("Wrong email or password");
    await this.orgs.acceptPendingInvites(user.id, user.email, { verified: !!user.emailVerifiedAt });
    return { user: toMe(user), ...(await this.issue(user, undefined, ua)) };
  }

  /**
   * Sign in or up with Google (its ID token carries a verified email). An existing account
   * with the same email is linked. If that account never verified its email, whoever set its
   * password may not own the address: the password is removed and its sessions are ended, so
   * a squatter can't keep access to the real owner's account.
   */
  async google(idToken: string, inviteToken?: string, ua?: string): Promise<AuthResponse> {
    const g = await verifyGoogleIdToken(idToken);
    let user = await this.prisma.user.findFirst({ where: { OR: [{ googleId: g.googleId }, { email: g.email }] } });
    const isNew = !user;
    if (user) {
      const squatted = !user.emailVerifiedAt && !!user.passwordHash && user.googleId !== g.googleId;
      if (squatted) {
        await this.prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
        await this.rt.disconnectUser(user.id);
        this.log.warn(`Google sign-in took over unverified account ${user.id}; password removed`);
      }
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleId: g.googleId,
          avatarUrl: user.avatarUrl ?? g.avatarUrl,
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
          ...(squatted && { passwordHash: null }),
        },
      });
    } else {
      user = await this.prisma.user.create({ data: { email: g.email, name: g.name, googleId: g.googleId, avatarUrl: g.avatarUrl, emailVerifiedAt: new Date() } });
    }
    const joined = await this.orgs.acceptPendingInvites(user.id, user.email, { token: inviteToken, verified: true });
    if (isNew && joined === 0) await this.orgs.createOrg(user.id, `${user.name.split(" ")[0]}'s team`, true);
    return { user: toMe(user), ...(await this.issue(user, undefined, ua)) };
  }

  /** One-click login for portfolio visitors. */
  async demoLogin(ua?: string): Promise<AuthResponse> {
    const user = await this.prisma.user.findUnique({ where: { email: DEMO_EMAIL } });
    if (!user) throw new UnauthorizedException("Demo account is not seeded");
    return { user: toMe(user), ...(await this.issue(user, undefined, ua)) };
  }

  // ---------------------------------------------------------------- tokens

  /**
   * Rotates a refresh token. A token already rotated more than 10 s ago being used again
   * means a stolen copy: revoke the whole family. Inside 10 s it's two tabs racing.
   */
  async refresh(token: string, ua?: string): Promise<AuthTokens> {
    if (!familyOf(token)) throw new UnauthorizedException();
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
    if (!stored) throw new UnauthorizedException();
    if (stored.revokedAt) {
      const live = await this.prisma.refreshToken.findFirst({ where: { family: stored.family, revokedAt: null } });
      if (live && Date.now() - stored.revokedAt.getTime() < 10_000) throw new UnauthorizedException("Token already rotated");
      await this.prisma.refreshToken.updateMany({ where: { family: stored.family, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.rt.disconnectUser(stored.userId, { only: stored.family });
      throw new UnauthorizedException(live ? "Refresh token reuse detected" : "Signed out");
    }
    if (stored.expiresAt < new Date()) throw new UnauthorizedException("Session expired");
    await this.prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    return this.issue(stored.user, { family: stored.family, startedAt: stored.startedAt }, ua ?? stored.userAgent ?? undefined);
  }

  async logout(token: string) {
    const family = familyOf(token);
    if (!family) return;
    const r = await this.prisma.refreshToken.findFirst({ where: { family }, select: { userId: true } });
    await this.prisma.refreshToken.updateMany({ where: { family, revokedAt: null }, data: { revokedAt: new Date() } });
    if (r) await this.rt.disconnectUser(r.userId, { only: family });
  }

  // ---------------------------------------------------------------- email verification

  async sendVerification(user: Pick<User, "id" | "email" | "name" | "emailVerifiedAt">) {
    if (user.emailVerifiedAt) throw new BadRequestException("Your email is already verified");
    if (user.email === DEMO_EMAIL) return;
    const token = await this.mint(user.id, "VERIFY_EMAIL", VERIFY_HOURS * 60);
    const link = `${webUrl()}/verify?token=${token}`;
    await this.mail.send(
      user.email,
      "Confirm your email for TaskFlow",
      `Hi ${user.name.split(" ")[0]},\n\nConfirm this is your email address:\n${link}\n\nThe link works for ${VERIFY_HOURS} hours. If you didn't sign up, ignore this email.`,
    );
  }

  async resendVerification(userId: string) {
    if (!this.mail.enabled) throw new BadRequestException("Email isn't set up on this server");
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    // Throttle per account as well as per IP: one email a minute.
    const recent = await this.prisma.authToken.findFirst({ where: { userId, kind: "VERIFY_EMAIL", createdAt: { gt: new Date(Date.now() - 60_000) } } });
    if (recent) throw new BadRequestException("A link was sent less than a minute ago. Check your inbox.");
    await this.sendVerification(user);
  }

  /** Marks the email verified, then joins any organisations that invited this address. */
  async verifyEmail(token: string): Promise<MeDTO> {
    const t = await this.consume(token, "VERIFY_EMAIL");
    const user = await this.prisma.user.update({ where: { id: t.userId }, data: { emailVerifiedAt: new Date() } });
    await this.orgs.acceptPendingInvites(user.id, user.email, { verified: true });
    return toMe(user);
  }

  // ---------------------------------------------------------------- password

  /** Always succeeds, whether or not the email exists, so it can't be used to list accounts. */
  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user || user.email === DEMO_EMAIL) return;
    const recent = await this.prisma.authToken.findFirst({ where: { userId: user.id, kind: "RESET_PASSWORD", createdAt: { gt: new Date(Date.now() - 60_000) } } });
    if (recent) return;
    const token = await this.mint(user.id, "RESET_PASSWORD", RESET_MINUTES);
    const link = `${webUrl()}/reset?token=${token}`;
    await this.mail.send(
      user.email,
      "Reset your TaskFlow password",
      `Someone asked to ${user.passwordHash ? "reset" : "set"} the password for ${user.email}.\n\n${link}\n\nThe link works for ${RESET_MINUTES} minutes and once only. If it wasn't you, ignore this email: nothing changes.`,
    );
  }

  /** Sets a new password, verifies the email (they used the inbox) and signs out every session. */
  async resetPassword(token: string, password: string, ua?: string): Promise<AuthResponse> {
    const t = await this.consume(token, "RESET_PASSWORD");
    await this.prisma.authToken.updateMany({ where: { userId: t.userId, kind: "RESET_PASSWORD", usedAt: null }, data: { usedAt: new Date() } });
    const user = await this.prisma.user.update({
      where: { id: t.userId },
      data: { passwordHash: await bcrypt.hash(password, 10), emailVerifiedAt: new Date() },
    });
    await this.endSessions(user.id);
    await this.mail.send(user.email, "Your TaskFlow password was changed", "Your password was just reset and every device was signed out. If this wasn't you, reset it again straight away.");
    return { user: toMe(user), ...(await this.issue(user, undefined, ua)) };
  }

  /** Change (or, for Google-only accounts, add) a password. Other sessions are signed out. */
  async changePassword(userId: string, fam: string | undefined, current: string | undefined, next: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.passwordHash && !(current && (await bcrypt.compare(current, user.passwordHash)))) {
      throw new ForbiddenException("Current password is wrong");
    }
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(next, 10) } });
    await this.endSessions(userId, fam);
    await this.mail.send(user.email, "Your TaskFlow password was changed", "Your password was changed and your other devices were signed out. If this wasn't you, reset your password now.");
  }

  // ---------------------------------------------------------------- profile, sessions, account

  async me(userId: string): Promise<MeDTO> {
    return toMe(await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }));
  }

  async updateProfile(userId: string, name: string): Promise<MeDTO> {
    return toMe(await this.prisma.user.update({ where: { id: userId }, data: { name } }));
  }

  async sessions(userId: string, fam?: string): Promise<SessionDTO[]> {
    const live = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    return live.map((t) => ({
      id: t.family,
      device: deviceLabel(t.userAgent),
      startedAt: t.startedAt.toISOString(),
      lastActiveAt: t.createdAt.toISOString(),
      current: t.family === fam,
    }));
  }

  async revokeSession(userId: string, family: string) {
    const r = await this.prisma.refreshToken.updateMany({ where: { userId, family, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!r.count) throw new NotFoundException("Session not found");
    await this.rt.disconnectUser(userId, { only: family });
  }

  /** Signs out every session (or all but `keep`). */
  async endSessions(userId: string, keep?: string) {
    await this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null, ...(keep && { family: { not: keep } }) }, data: { revokedAt: new Date() } });
    await this.rt.disconnectUser(userId, keep ? { except: keep } : {});
  }

  /**
   * Deletes the account. Organisations where this person is the only member go with it; an
   * organisation where they are the last owner but others remain must be handed over first.
   */
  async deleteAccount(userId: string, confirmEmail: string, password?: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { orgs: { include: { org: { include: { members: true } } } } } });
    if (confirmEmail.toLowerCase() !== user.email) throw new BadRequestException("Type your email address to confirm");
    if (user.passwordHash && !(password && (await bcrypt.compare(password, user.passwordHash)))) throw new ForbiddenException("Password is wrong");

    const blocking = user.orgs.filter(
      (m) => m.role === "OWNER" && m.org.members.length > 1 && !m.org.members.some((x) => x.userId !== userId && x.role === "OWNER"),
    );
    if (blocking.length) {
      throw new ConflictException(`Make someone else an owner of ${blocking.map((m) => m.org.name).join(", ")} first`);
    }
    const solo = user.orgs.filter((m) => m.org.members.length === 1).map((m) => m.orgId);
    await this.rt.disconnectUser(userId);
    await this.prisma.$transaction([
      // Tickets they created or were assigned stay with the team (SetNull); their own comments,
      // uploads, invites and notifications are removed with them (Cascade).
      this.prisma.organization.deleteMany({ where: { id: { in: solo } } }),
      this.prisma.user.delete({ where: { id: userId } }),
    ]);
  }

  // ---------------------------------------------------------------- internals

  private async mint(userId: string, kind: AuthTokenKind, minutes: number): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    await this.prisma.authToken.create({ data: { userId, kind, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + minutes * 60_000) } });
    return token;
  }

  private async consume(token: string, kind: AuthTokenKind) {
    const t = await this.prisma.authToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!t || t.kind !== kind || t.usedAt || t.expiresAt < new Date()) {
      throw new BadRequestException(kind === "VERIFY_EMAIL" ? "This confirmation link has expired or was already used" : "This reset link has expired or was already used");
    }
    await this.prisma.authToken.update({ where: { id: t.id }, data: { usedAt: new Date() } });
    return t;
  }

  private async issue(user: Pick<User, "id" | "email">, cont?: { family: string; startedAt: Date }, ua?: string): Promise<AuthTokens> {
    const refresh = newRefreshToken(cont?.family);
    const accessToken = this.jwt.sign(
      { sub: user.id, email: user.email, fam: refresh.family },
      { secret: process.env.JWT_ACCESS_SECRET, expiresIn: (process.env.JWT_ACCESS_TTL ?? "15m") as never },
    );
    const days = Number(process.env.JWT_REFRESH_TTL_DAYS ?? 30);
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        family: refresh.family,
        tokenHash: refresh.hash,
        expiresAt: new Date(Date.now() + days * 86_400_000),
        userAgent: ua?.slice(0, 300) ?? null,
        ...(cont && { startedAt: cont.startedAt }),
      },
    });
    return { accessToken, refreshToken: refresh.token };
  }
}
