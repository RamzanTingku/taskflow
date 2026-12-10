import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CurrentUser, type AuthUser } from "../common/auth.guard";
import { ZodPipe } from "../common/zod.pipe";
import { NotificationsService } from "./notifications.service";

const schema = z.object({ token: z.string().startsWith("ExponentPushToken[") });

@ApiTags("notifications")
@ApiBearerAuth()
@Controller("push-tokens")
export class NotificationsController {
  constructor(private readonly svc: NotificationsService) {}

  @Post()
  @HttpCode(204)
  async register(@CurrentUser() user: AuthUser, @Body(new ZodPipe(schema)) body: { token: string }) {
    await this.svc.register(user.id, body.token);
  }
}
