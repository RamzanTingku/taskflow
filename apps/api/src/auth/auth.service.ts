import { ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { AuthTokens, LoginInput, RegisterInput, UserDTO } from "@taskflow/shared";
import bcrypt from "bcryptjs";
import { toUser } from "../common/mappers";
import { PrismaService } from "../prisma/prisma.service";
import { familyOf, hashToken, newRefreshToken } from "./tokens";

export const DEMO_EMAIL = "demo@taskflow.dev";

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async register(input: RegisterInput): Promise<AuthTokens & { user: UserDTO }> {
    const email = input.email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictException("Email already registered");
    }
    const user = await this.prisma.user.create({
      data: {
        email,
        name: input.name,
        passwordHash: await bcrypt.hash(input.password, 10),
        // Every new user gets a personal workspace with a starter board.
        memberships: {
          create: {
            role: "OWNER",
            workspace: {
              create: {
                name: `${input.name.split(" ")[0]}'s workspace`,
                key: "TF",
                boards: {
                  create: {
                    name: "First board",
                    columns: {
                      create: ["Backlog", "In progress", "Review", "Done"].map((name, i) => ({
                        name,
                        position: (i + 1) * 1024,
                      })),
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    return { user: toUser(user), ...(await this.issue(user.id, user.email)) };
  }

  async login(input: LoginInput): Promise<AuthTokens & { user: UserDTO }> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
      throw new UnauthorizedException("Wrong email or password");
    }
    return { user: toUser(user), ...(await this.issue(user.id, user.email)) };
  }

  /** One-click login for portfolio visitors. */
  async demoLogin() {
    const user = await this.prisma.user.findUnique({ where: { email: DEMO_EMAIL } });
    if (!user) throw new UnauthorizedException("Demo account is not seeded");
    return { user: toUser(user), ...(await this.issue(user.id, user.email)) };
  }

  /**
   * Rotates a refresh token. If a token that was already rotated is presented again,
   * someone has a stolen copy: revoke the whole family so both parties are logged out.
   */
  async refresh(token: string): Promise<AuthTokens> {
    const family = familyOf(token);
    if (!family) throw new UnauthorizedException();
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (!stored) throw new UnauthorizedException();
    if (stored.revokedAt) {
      // Two tabs refreshing at the same moment is not theft: give a short grace window.
      if (Date.now() - stored.revokedAt.getTime() < 10_000) throw new UnauthorizedException("Token already rotated");
      await this.prisma.refreshToken.updateMany({
        where: { family: stored.family, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException("Refresh token reuse detected");
    }
    if (stored.expiresAt < new Date()) throw new UnauthorizedException("Session expired");
    await this.prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    return this.issue(stored.userId, stored.user.email, stored.family);
  }

  async logout(token: string) {
    const family = familyOf(token);
    if (!family) return;
    await this.prisma.refreshToken.updateMany({ where: { family, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async me(userId: string): Promise<UserDTO> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return toUser(user);
  }

  private async issue(userId: string, email: string, family?: string): Promise<AuthTokens> {
    const accessToken = this.jwt.sign(
      { sub: userId, email },
      { secret: process.env.JWT_ACCESS_SECRET, expiresIn: (process.env.JWT_ACCESS_TTL ?? "15m") as never },
    );
    const refresh = newRefreshToken(family);
    const days = Number(process.env.JWT_REFRESH_TTL_DAYS ?? 30);
    await this.prisma.refreshToken.create({
      data: {
        userId,
        family: refresh.family,
        tokenHash: refresh.hash,
        expiresAt: new Date(Date.now() + days * 86_400_000),
      },
    });
    return { accessToken, refreshToken: refresh.token };
  }
}
