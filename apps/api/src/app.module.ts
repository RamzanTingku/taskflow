import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AuthModule } from "./auth/auth.module";
import { BoardsModule } from "./boards/boards.module";
import { AccessService } from "./common/access.service";
import { JwtAuthGuard } from "./common/auth.guard";
import { DemoResetService } from "./health/demo-reset.service";
import { HealthController } from "./health/health.controller";
import { NotificationsModule } from "./notifications/notifications.module";
import { PrismaModule } from "./prisma/prisma.module";
import { RealtimeModule } from "./realtime/realtime.module";
import { TasksModule } from "./tasks/tasks.module";
import { WorkspacesModule } from "./workspaces/workspaces.module";
import { Global } from "@nestjs/common";

@Global()
@Module({ providers: [AccessService], exports: [AccessService] })
class AccessModule {}

@Module({
  imports: [
    JwtModule.register({ global: true }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    ScheduleModule.forRoot(),
    PrismaModule,
    AccessModule,
    RealtimeModule,
    NotificationsModule,
    AuthModule,
    WorkspacesModule,
    BoardsModule,
    TasksModule,
  ],
  controllers: [HealthController],
  providers: [
    DemoResetService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule {}
