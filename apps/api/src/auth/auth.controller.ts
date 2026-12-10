import { Body, Controller, Get, HttpCode, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { googleLoginSchema, loginSchema, registerSchema, type LoginInput, type RegisterInput } from "@taskflow/shared";
import { z } from "zod";
import { CurrentUser, Public, type AuthUser } from "../common/auth.guard";
import { ZodPipe } from "../common/zod.pipe";
import { AuthService } from "./auth.service";

const refreshSchema = z.object({ refreshToken: z.string().min(10) });

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("register")
  register(@Body(new ZodPipe(registerSchema)) body: RegisterInput) {
    return this.auth.register(body);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post("login")
  login(@Body(new ZodPipe(loginSchema)) body: LoginInput) {
    return this.auth.login(body);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post("google")
  google(@Body(new ZodPipe(googleLoginSchema)) body: { idToken: string; inviteToken?: string }) {
    return this.auth.google(body.idToken, body.inviteToken);
  }

  /** Lets clients hide the Google button when the server has no client IDs. */
  @Public()
  @Get("providers")
  providers() {
    const ids = (process.env.GOOGLE_CLIENT_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    return { google: ids.length > 0, googleWebClientId: process.env.GOOGLE_WEB_CLIENT_ID ?? ids[0] ?? null };
  }

  @Public()
  @HttpCode(200)
  @Post("demo")
  demo() {
    return this.auth.demoLogin();
  }

  @Public()
  @HttpCode(200)
  @Post("refresh")
  refresh(@Body(new ZodPipe(refreshSchema)) body: { refreshToken: string }) {
    return this.auth.refresh(body.refreshToken);
  }

  @Public()
  @HttpCode(204)
  @Post("logout")
  async logout(@Body(new ZodPipe(refreshSchema)) body: { refreshToken: string }) {
    await this.auth.logout(body.refreshToken);
  }

  @ApiBearerAuth()
  @Get("me")
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }
}
