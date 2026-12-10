import { Body, Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CurrentUser, Public, type AuthUser } from "../common/auth.guard";
import { ZodPipe } from "../common/zod.pipe";
import { NotificationsService } from "./notifications.service";

const expoSchema = z.object({ token: z.string().startsWith("ExponentPushToken[") });
const webSchema = z.object({ endpoint: z.string().url(), keys: z.object({ p256dh: z.string(), auth: z.string() }) });

@ApiTags("notifications")
@ApiBearerAuth()
@Controller()
export class NotificationsController {
  constructor(private readonly svc: NotificationsService) {}

  @Get("notifications")
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }

  @Post("notifications/read")
  @HttpCode(204)
  readAll(@CurrentUser() u: AuthUser) {
    return this.svc.markRead(u.id);
  }

  @Post("notifications/:id/read")
  @HttpCode(204)
  read(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    return this.svc.markRead(u.id, id);
  }

  @Get("push/channels")
  channels(@CurrentUser() u: AuthUser) {
    return this.svc.channels(u.id);
  }

  @Public()
  @Get("push/vapid-key")
  vapid() {
    return { publicKey: this.svc.webPushPublicKey };
  }

  @Post("push/expo")
  @HttpCode(204)
  expo(@CurrentUser() u: AuthUser, @Body(new ZodPipe(expoSchema)) b: { token: string }) {
    return this.svc.registerExpo(u.id, b.token);
  }

  @Post("push/web")
  @HttpCode(204)
  web(@CurrentUser() u: AuthUser, @Body(new ZodPipe(webSchema)) b: z.infer<typeof webSchema>) {
    return this.svc.registerWeb(u.id, b);
  }

  @Post("push/web/unsubscribe")
  @HttpCode(204)
  webOff(@Body(new ZodPipe(z.object({ endpoint: z.string() }))) b: { endpoint: string }) {
    return this.svc.unregisterWeb(b.endpoint);
  }

  /** "Send me a test" button in settings: exercises every channel for this user. */
  @Post("push/test")
  @HttpCode(204)
  async test(@CurrentUser() u: AuthUser) {
    await this.svc.send([u.id], { type: "COMMENTED", actorId: null, title: "TaskFlow test notification", body: "Push is working on this device.", url: "/" });
  }
}
