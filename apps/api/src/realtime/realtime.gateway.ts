import { Logger } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConnectedSocket, MessageBody, OnGatewayInit, SubscribeMessage, WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import { WS, type UserDTO } from "@taskflow/shared";
import type { Server, Socket } from "socket.io";
import { AccessService } from "../common/access.service";
import { toUser } from "../common/mappers";
import { PrismaService } from "../prisma/prisma.service";

type AuthedSocket = Socket & { data: { user?: UserDTO; fam?: string } };
const projectRoom = (id: string) => `project:${id}`;
const userRoom = (id: string) => `user:${id}`;

/**
 * Real-time layer. Each socket joins `user:<id>` (notifications, access changes) and
 * one `project:<id>` room per open project. REST handlers broadcast through `toProject()`
 * and `toUser()`, so changes from any client reach everyone. With the Redis adapter this
 * works across several API instances.
 */
@WebSocketGateway({ cors: { origin: true, credentials: true } })
export class RealtimeGateway implements OnGatewayInit {
  @WebSocketServer() server!: Server;
  private readonly log = new Logger(RealtimeGateway.name);

  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService, private readonly access: AccessService) {}

  /**
   * Authenticate in handshake middleware: a bad or expired token surfaces on the client as
   * `connect_error: unauthorized`, which it answers by refreshing and reconnecting.
   */
  afterInit(server: Server) {
    server.use(async (socket: AuthedSocket, next) => {
      try {
        const token = socket.handshake.auth?.token as string | undefined;
        const payload = this.jwt.verify<{ sub: string; fam?: string }>(token ?? "", { secret: process.env.JWT_ACCESS_SECRET });
        const user = await this.prisma.user.findUniqueOrThrow({ where: { id: payload.sub } });
        // A signed-out session must not keep a live connection through a still-valid access token.
        if (payload.fam && !(await this.prisma.refreshToken.findFirst({ where: { family: payload.fam, revokedAt: null } }))) {
          throw new Error("session revoked");
        }
        socket.data.user = toUser(user);
        socket.data.fam = payload.fam;
        await socket.join(userRoom(user.id));
        // Rooms are already empty in "disconnect", so capture them while leaving.
        socket.on("disconnecting", () => {
          const ids = [...socket.rooms].filter((r) => r.startsWith("project:")).map((r) => r.slice(8));
          setTimeout(() => ids.forEach((id) => void this.broadcastPresence(id)), 0);
        });
        next();
      } catch {
        next(new Error("unauthorized"));
      }
    });
  }

  @SubscribeMessage(WS.JOIN_PROJECT)
  async join(@ConnectedSocket() socket: AuthedSocket, @MessageBody() projectId: string) {
    const user = socket.data.user;
    if (!user || !(await this.access.project(user.id, projectId))) return { ok: false };
    await socket.join(projectRoom(projectId));
    await this.broadcastPresence(projectId);
    return { ok: true };
  }

  @SubscribeMessage(WS.LEAVE_PROJECT)
  async leave(@ConnectedSocket() socket: AuthedSocket, @MessageBody() projectId: string) {
    await socket.leave(projectRoom(projectId));
    await this.broadcastPresence(projectId);
  }

  toProject(projectId: string, event: string, payload: unknown) {
    this.server?.to(projectRoom(projectId)).emit(event, payload);
  }

  toUser(userId: string, event: string, payload: unknown) {
    this.server?.to(userRoom(userId)).emit(event, payload);
  }

  /**
   * Closes a user's live connections: every one, or all but one session family. Used on
   * sign-out, password change and account deletion.
   */
  async disconnectUser(userId: string, opts: { only?: string; except?: string } = {}) {
    if (!this.server) return;
    for (const s of await this.server.in(userRoom(userId)).fetchSockets()) {
      const fam = (s.data as { fam?: string }).fam;
      if (opts.only && fam !== opts.only) continue;
      if (opts.except && fam === opts.except) continue;
      s.emit(WS.SESSION_ENDED, {});
      s.disconnect(true);
    }
  }

  /** Removes a user's live connections from projects they just lost access to. */
  async revokeProjects(userId: string, projectIds: string[]) {
    if (!this.server) return;
    for (const pid of projectIds) {
      const sockets = await this.server.in(userRoom(userId)).fetchSockets();
      for (const s of sockets) s.leave(projectRoom(pid));
      await this.broadcastPresence(pid);
    }
  }

  private async broadcastPresence(projectId: string) {
    const sockets = await this.server.in(projectRoom(projectId)).fetchSockets();
    const users = new Map<string, UserDTO>();
    for (const s of sockets) if (s.data.user) users.set(s.data.user.id, s.data.user);
    this.server.to(projectRoom(projectId)).emit(WS.PRESENCE, { projectId, users: [...users.values()] });
    this.log.debug(`presence ${projectId}: ${users.size}`);
  }
}
