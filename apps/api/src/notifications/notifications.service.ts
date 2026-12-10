import { Injectable, Logger } from "@nestjs/common";
import { ticketRef, type TaskDTO } from "@taskflow/shared";
import { PrismaService } from "../prisma/prisma.service";

/** Sends Expo push notifications to the mobile app. */
@Injectable()
export class NotificationsService {
  private readonly log = new Logger(NotificationsService.name);
  constructor(private readonly prisma: PrismaService) {}

  async register(userId: string, token: string) {
    await this.prisma.pushToken.upsert({ where: { token }, create: { token, userId }, update: { userId } });
  }

  async taskAssigned(userId: string, task: TaskDTO) {
    const tokens = await this.prisma.pushToken.findMany({ where: { userId } });
    if (!tokens.length) return;
    const board = await this.prisma.task.findUnique({
      where: { id: task.id },
      select: { boardId: true, board: { select: { workspace: { select: { key: true } } } } },
    });
    const ref = ticketRef(board?.board.workspace.key ?? "TF", task.number);
    try {
      await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          tokens.map((t) => ({
            to: t.token,
            title: `${ref} assigned to you`,
            body: task.title,
            data: { boardId: board?.boardId, taskId: task.id },
          })),
        ),
      });
    } catch (e) {
      this.log.warn(`push failed: ${(e as Error).message}`);
    }
  }
}
