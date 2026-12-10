import { ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { AuthResponse, AuthTokens, LoginInput, RegisterInput, UserDTO } from "@taskflow/shared";
import bcrypt from "bcryptjs";
import { toUser } from "../common/mappers";
import { OrgsService } from "../orgs/orgs.service";
import { PrismaService } from "../prisma/prisma.service";
import { verifyGoogleIdToken } from "./google";
import { familyOf, hashToken, newRefreshToken } from "./tokens";

export const DEMO_EMAIL = "demo@taskflow.dev";

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly orgs: OrgsService,
  ) {}

  /**
   * Email + password sign-up. Joins the inviting organisation when an invite token is
   * given; otherwise creates an organisation (named by the user, or "<Name>'s team").
   */
  async register(input: RegisterInput): Promise<AuthResponse> {
    const email = input.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException(
        existing.googleId && !existing.passwordHash ? "This email uses Google sign-in" : "Email already registered",
      );
    }
    const user = await this.prisma.user.create({
      data: { email, name: input.name, passwordHash: await bcrypt.hash(input.password, 10) },
    });
    await this.onboard(user.id, email, input.name, input.inviteToken, input.orgName);
    return { user: toUser(user), ...(await this.issue(user.id, user.email)) };
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
    if (user && !user.passwordHash && user.googleId) throw new UnauthorizedException("This account uses Google sign-in");
    if (!user?.passwordHash || !(await bcrypt.compare(input.password, user.passwordHash))) {
      throw new UnauthorizedException("Wrong email or password");
    }
    await this.orgs.acceptPendingInvites(user.id, user.email);
    return { user: toUser(user), ...(await this.issue(user.id, user.email)) };
  }

  /** Sign in or sign up with Google. Links to an existing account with the same verified email. */
  async google(idToken: string, inviteToken?: string): Promise<AuthResponse> {
    const g = await verifyGoogleIdToken(idToken);
    let user = await this.prisma.user.findFirst({ where: { OR: [{ googleId: g.googleId }, { email: g.email }] } });
    const isNew = !user;
    if (user) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { googleId: g.googleId, avatarUrl: user.avatarUrl ?? g.avatarUrl },
      });
    } else {
      user = await this.prisma.user.create({ data: { email: g.email, name: g.name, googleId: g.googleId, avatarUrl: g.avatarUrl } });
    }
    if (isNew) await this.onboard(user.id, user.email, user.name, inviteToken);
    else await this.orgs.acceptPendingInvites(user.id, user.email, inviteToken);
    return { user: toUser(user), ...(await this.issue(user.id, user.email)) };
  }

  /** One-click login for portfolio visitors. */
  async demoLogin(): Promise<AuthResponse> {
    const user = await this.prisma.user.findUnique({ where: { email: DEMO_EMAIL } });
    if (!user) throw new UnauthorizedException("Demo account is not seeded");
    return { user: toUser(user), ...(await this.issue(user.id, user.email)) };
  }

  /**
   * Rotates a refresh token. A token already rotated more than 10 s ago being used again
   * means a stolen copy: revoke the whole family. Inside 10 s it's two tabs racing.
   */
  async refresh(token: string): Promise<AuthTokens> {
    if (!familyOf(token)) throw new UnauthorizedException();
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
    if (!stored) throw new UnauthorizedException();
    if (stored.revokedAt) {
      if (Date.now() - stored.revokedAt.getTime() < 10_000) throw new UnauthorizedException("Token already rotated");
      await this.prisma.refreshToken.updateMany({ where: { family: stored.family, revokedAt: null }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException("Refresh token reuse detected");
    }
    if (stored.expiresAt < new Date()) throw new UnauthorizedException("Session expired");
    await this.prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    return this.issue(stored.userId, stored.user.email, stored.family);
  }

  async logout(token: string) {
    const family = familyOf(token);
    if (family) await this.prisma.refreshToken.updateMany({ where: { family, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async me(userId: string): Promise<UserDTO> {
    return toUser(await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }));
  }

  private async onboard(userId: string, email: string, name: string, inviteToken?: string, orgName?: string) {
    const joined = await this.orgs.acceptPendingInvites(userId, email, inviteToken);
    if (joined === 0 || orgName) await this.orgs.createOrg(userId, orgName ?? `${name.split(" ")[0]}'s team`, true);
  }

  private async issue(userId: string, email: string, family?: string): Promise<AuthTokens> {
    const accessToken = this.jwt.sign(
      { sub: userId, email },
      { secret: process.env.JWT_ACCESS_SECRET, expiresIn: (process.env.JWT_ACCESS_TTL ?? "15m") as never },
    );
    const refresh = newRefreshToken(family);
    const days = Number(process.env.JWT_REFRESH_TTL_DAYS ?? 30);
    await this.prisma.refreshToken.create({
      data: { userId, family: refresh.family, tokenHash: refresh.hash, expiresAt: new Date(Date.now() + days * 86_400_000) },
    });
    return { accessToken, refreshToken: refresh.token };
  }
}
