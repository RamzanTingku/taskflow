import { Injectable, Logger } from "@nestjs/common";
import { WS, type NotificationDTO, type NotificationType } from "@taskflow/shared";
import webpush from "web-push";
import type { Notification, User } from "@prisma/client";
import { toUser, userSelect } from "../common/mappers";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";

export interface NotifyInput {
  type: NotificationType;
  actorId?: string | null;
  title: string;
  body: string;
  projectId?: string | null;
  taskId?: string | null;
  /** Path clients open on tap; defaults to the ticket. */
  url?: string;
}

const vapid = {
  publicKey: process.env.VAPID_PUBLIC_KEY ?? "",
  privateKey: process.env.VAPID_PRIVATE_KEY ?? "",
};
if (vapid.publicKey && vapid.privateKey) {
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@taskflow.dev", vapid.publicKey, vapid.privateKey);
}

/**
 * One call fans a notification out to every channel:
 * 1. a row in the in-app inbox, 2. a live socket event to `user:<id>`,
 * 3. Expo push (iOS/Android), 4. Web Push (browsers with a subscription).
 * The actor never notifies themselves.
 */
@Injectable()
export class NotificationsService {
  private readonly log = new Logger(NotificationsService.name);
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  get webPushPublicKey() {
    return vapid.publicKey || null;
  }

  async send(userIds: string[], n: NotifyInput) {
    const targets = [...new Set(userIds)].filter((id) => id && id !== n.actorId);
    if (!targets.length) return;
    const url = n.url ?? (n.projectId && n.taskId ? `/p/${n.projectId}?ticket=${n.taskId}` : "/");
    for (const userId of targets) {
      const row = await this.prisma.notification.create({
        data: { userId, actorId: n.actorId ?? null, type: n.type, title: n.title, body: n.body, projectId: n.projectId ?? null, taskId: n.taskId ?? null },
        include: { actor: { select: userSelect } },
      });
      this.rt.toUser(userId, WS.NOTIFICATION, this.toDTO(row));
    }
    const payload = { title: n.title, body: n.body, url, projectId: n.projectId ?? null, taskId: n.taskId ?? null };
    void this.expoPush(targets, payload);
    void this.webPush(targets, payload);
  }

  async list(userId: string) {
    const rows = await this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { actor: { select: userSelect } },
    });
    const unread = await this.prisma.notification.count({ where: { userId, readAt: null } });
    return { unread, items: rows.map((r) => this.toDTO(r)) };
  }

  async markRead(userId: string, id?: string) {
    await this.prisma.notification.updateMany({ where: { userId, readAt: null, ...(id && { id }) }, data: { readAt: new Date() } });
  }

  async registerExpo(userId: string, token: string) {
    await this.prisma.pushToken.upsert({ where: { token }, create: { token, userId }, update: { userId } });
  }

  async registerWeb(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }) {
    await this.prisma.webPushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      create: { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userId },
      update: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
    });
  }

  async unregisterWeb(endpoint: string) {
    await this.prisma.webPushSubscription.deleteMany({ where: { endpoint } });
  }

  async channels(userId: string) {
    const [expo, web] = await Promise.all([
      this.prisma.pushToken.count({ where: { userId } }),
      this.prisma.webPushSubscription.count({ where: { userId } }),
    ]);
    return { expo, web, webPushAvailable: !!this.webPushPublicKey };
  }

  private async expoPush(userIds: string[], p: { title: string; body: string; url: string; projectId: string | null; taskId: string | null }) {
    const tokens = await this.prisma.pushToken.findMany({ where: { userId: { in: userIds } } });
    if (!tokens.length) return;
    try {
      const res = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(tokens.map((t) => ({ to: t.token, title: p.title, body: p.body, sound: "default", data: p }))),
      });
      const json = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
      // Drop tokens Expo says are dead so we stop sending to uninstalled apps.
      const dead = (json.data ?? []).map((r, i) => (r.details?.error === "DeviceNotRegistered" ? tokens[i]!.token : null)).filter(Boolean) as string[];
      if (dead.length) await this.prisma.pushToken.deleteMany({ where: { token: { in: dead } } });
    } catch (e) {
      this.log.warn(`expo push failed: ${(e as Error).message}`);
    }
  }

  private async webPush(userIds: string[], p: object) {
    if (!this.webPushPublicKey) return;
    const subs = await this.prisma.webPushSubscription.findMany({ where: { userId: { in: userIds } } });
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(p), { TTL: 3600 });
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) await this.prisma.webPushSubscription.delete({ where: { id: s.id } }).catch(() => {});
          else this.log.warn(`web push failed (${status}): ${(e as Error).message}`);
        }
      }),
    );
  }

  private toDTO(r: Notification & { actor: Pick<User, "id" | "email" | "name" | "avatarUrl"> | null }): NotificationDTO {
    return {
      id: r.id,
      type: r.type,
      title: r.title,
      body: r.body,
      actor: r.actor ? toUser(r.actor) : null,
      projectId: r.projectId,
      taskId: r.taskId,
      readAt: r.readAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    };
  }
}
