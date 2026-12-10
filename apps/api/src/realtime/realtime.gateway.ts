import { Logger } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { WS, type UserDTO } from "@taskflow/shared";
import type { Server, Socket } from "socket.io";
import { AccessService } from "../common/access.service";
import { toUser } from "../common/mappers";
import { PrismaService } from "../prisma/prisma.service";

type AuthedSocket = Socket & { data: { user?: UserDTO } };
const room = (boardId: string) => `board:${boardId}`;

/**
 * Real-time board updates. Clients authenticate with their access token in the
 * handshake, then join one room per open board. REST handlers broadcast through
 * `toBoard()`, so mutations from any client (web, mobile, curl) reach everyone.
 */
@WebSocketGateway({ cors: { origin: true, credentials: true } })
export class RealtimeGateway implements OnGatewayInit {
  @WebSocketServer() server!: Server;
  private readonly log = new Logger(RealtimeGateway.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /**
   * Authenticate in handshake middleware rather than after connecting: a bad or expired
   * token then surfaces on the client as `connect_error: unauthorized`, which the client
   * answers by refreshing its token and reconnecting. (A server-side disconnect after
   * connecting would stop socket.io-client from ever retrying.)
   */
  afterInit(server: Server) {
    server.use(async (socket: AuthedSocket, next) => {
      try {
        const token = socket.handshake.auth?.token as string | undefined;
        const payload = this.jwt.verify<{ sub: string }>(token ?? "", { secret: process.env.JWT_ACCESS_SECRET });
        const user = await this.prisma.user.findUniqueOrThrow({ where: { id: payload.sub } });
        socket.data.user = toUser(user);
        // Rooms are already empty in "disconnect", so capture them while leaving.
        socket.on("disconnecting", () => {
          const boards = [...socket.rooms].filter((r) => r.startsWith("board:")).map((r) => r.slice(6));
          setTimeout(() => boards.forEach((b) => void this.broadcastPresence(b)), 0);
        });
        next();
      } catch {
        next(new Error("unauthorized"));
      }
    });
  }

  @SubscribeMessage(WS.JOIN_BOARD)
  async join(@ConnectedSocket() socket: AuthedSocket, @MessageBody() boardId: string) {
    const user = socket.data.user;
    if (!user) return { ok: false };
    try {
      await this.access.requireBoardRole(user.id, boardId, "VIEWER");
    } catch {
      return { ok: false };
    }
    await socket.join(room(boardId));
    await this.broadcastPresence(boardId);
    return { ok: true };
  }

  @SubscribeMessage(WS.LEAVE_BOARD)
  async leave(@ConnectedSocket() socket: AuthedSocket, @MessageBody() boardId: string) {
    await socket.leave(room(boardId));
    await this.broadcastPresence(boardId);
  }

  toBoard(boardId: string, event: string, payload: unknown) {
    this.server?.to(room(boardId)).emit(event, payload);
  }

  private async broadcastPresence(boardId: string) {
    // fetchSockets() works across instances when the Redis adapter is enabled.
    const sockets = await this.server.in(room(boardId)).fetchSockets();
    const users = new Map<string, UserDTO>();
    for (const s of sockets) if (s.data.user) users.set(s.data.user.id, s.data.user);
    this.server.to(room(boardId)).emit(WS.PRESENCE, { boardId, users: [...users.values()] });
    this.log.debug(`presence ${boardId}: ${users.size}`);
  }
}
