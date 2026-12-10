import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  changePasswordSchema,
  deleteAccountSchema,
  forgotPasswordSchema,
  googleLoginSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  updateProfileSchema,
  verifyEmailSchema,
  type LoginInput,
  type RegisterInput,
} from "@taskflow/shared";
import { z } from "zod";
import { CurrentUser, isDemo, NoDemo, Public, type AuthUser } from "../common/auth.guard";
import { ZodPipe } from "../common/zod.pipe";
import { MailService } from "../mail/mail.service";
import { AuthService } from "./auth.service";

const refreshSchema = z.object({ refreshToken: z.string().min(10) });

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly mail: MailService,
  ) {}

  // ---- Sign in / up ----

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("register")
  register(@Body(new ZodPipe(registerSchema)) body: RegisterInput, @Headers("user-agent") ua?: string) {
    return this.auth.register(body, ua);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post("login")
  login(@Body(new ZodPipe(loginSchema)) body: LoginInput, @Headers("user-agent") ua?: string) {
    return this.auth.login(body, ua);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post("google")
  google(@Body(new ZodPipe(googleLoginSchema)) body: { idToken: string; inviteToken?: string }, @Headers("user-agent") ua?: string) {
    return this.auth.google(body.idToken, body.inviteToken, ua);
  }

  /** Lets clients hide the Google button when the server has no client IDs. */
  @Public()
  @Get("providers")
  providers() {
    const ids = (process.env.GOOGLE_CLIENT_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    return {
      google: ids.length > 0,
      googleWebClientId: process.env.GOOGLE_WEB_CLIENT_ID || ids[0] || null,
      /** Whether this server sends email (verification, password reset, invites). */
      email: this.mail.enabled,
    };
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post("demo")
  demo(@Headers("user-agent") ua?: string) {
    return this.auth.demoLogin(ua);
  }

  // ---- Tokens ----

  @Public()
  @HttpCode(200)
  @Post("refresh")
  refresh(@Body(new ZodPipe(refreshSchema)) body: { refreshToken: string }, @Headers("user-agent") ua?: string) {
    return this.auth.refresh(body.refreshToken, ua);
  }

  @Public()
  @HttpCode(204)
  @Post("logout")
  async logout(@Body(new ZodPipe(refreshSchema)) body: { refreshToken: string }) {
    await this.auth.logout(body.refreshToken);
  }

  // ---- Email verification ----

  @ApiBearerAuth()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(204)
  @Post("verify-email/send")
  async resendVerification(@CurrentUser() u: AuthUser) {
    await this.auth.resendVerification(u.id);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post("verify-email")
  verifyEmail(@Body(new ZodPipe(verifyEmailSchema)) body: { token: string }) {
    return this.auth.verifyEmail(body.token);
  }

  // ---- Password ----

  @Public()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(204)
  @Post("forgot-password")
  async forgot(@Body(new ZodPipe(forgotPasswordSchema)) body: { email: string }) {
    await this.auth.forgotPassword(body.email);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post("reset-password")
  reset(@Body(new ZodPipe(resetPasswordSchema)) body: { token: string; password: string }, @Headers("user-agent") ua?: string) {
    return this.auth.resetPassword(body.token, body.password, ua);
  }

  @ApiBearerAuth()
  @NoDemo()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(204)
  @Post("password")
  async changePassword(@CurrentUser() u: AuthUser, @Body(new ZodPipe(changePasswordSchema)) body: { currentPassword?: string; newPassword: string }) {
    await this.auth.changePassword(u.id, u.fam, body.currentPassword, body.newPassword);
  }

  // ---- Profile, sessions, account ----

  @ApiBearerAuth()
  @Get("me")
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @ApiBearerAuth()
  @NoDemo()
  @Patch("me")
  updateMe(@CurrentUser() u: AuthUser, @Body(new ZodPipe(updateProfileSchema)) body: { name: string }) {
    return this.auth.updateProfile(u.id, body.name);
  }

  @ApiBearerAuth()
  @NoDemo()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(204)
  @Delete("me")
  async deleteMe(@CurrentUser() u: AuthUser, @Body(new ZodPipe(deleteAccountSchema)) body: { confirmEmail: string; password?: string }) {
    await this.auth.deleteAccount(u.id, body.confirmEmail, body.password);
  }

  @ApiBearerAuth()
  @Get("sessions")
  sessions(@CurrentUser() u: AuthUser) {
    // Everyone shares the demo account: show visitors only their own sign-in.
    return this.auth.sessions(u.id, u.fam).then((l) => (isDemo(u) ? l.filter((x) => x.current) : l));
  }

  /** Signs out every other device. */
  @ApiBearerAuth()
  @NoDemo()
  @HttpCode(204)
  @Post("sessions/revoke-others")
  async revokeOthers(@CurrentUser() u: AuthUser) {
    await this.auth.endSessions(u.id, u.fam);
  }

  @ApiBearerAuth()
  @NoDemo()
  @HttpCode(204)
  @Delete("sessions/:id")
  async revokeSession(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.auth.revokeSession(u.id, id);
  }
}
