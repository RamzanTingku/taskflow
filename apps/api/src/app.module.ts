import { Global, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AttachmentsModule } from "./attachments/attachments.module";
import { AuthModule } from "./auth/auth.module";
import { AccessService } from "./common/access.service";
import { JwtAuthGuard } from "./common/auth.guard";
import { DemoResetService } from "./health/demo-reset.service";
import { HealthController } from "./health/health.controller";
import { MailModule } from "./mail/mail.service";
import { NotificationsModule } from "./notifications/notifications.module";
import { OrgsModule } from "./orgs/orgs.module";
import { PrismaModule } from "./prisma/prisma.module";
import { ProjectsModule } from "./projects/projects.module";
import { RealtimeModule } from "./realtime/realtime.module";
import { TasksModule } from "./tasks/tasks.module";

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
    MailModule,
    RealtimeModule,
    NotificationsModule,
    AttachmentsModule,
    OrgsModule,
    AuthModule,
    ProjectsModule,
    TasksModule,
  ],
  controllers: [HealthController],
  providers: [DemoResetService, { provide: APP_GUARD, useClass: ThrottlerGuard }, { provide: APP_GUARD, useClass: JwtAuthGuard }],
})
export class AppModule {}
