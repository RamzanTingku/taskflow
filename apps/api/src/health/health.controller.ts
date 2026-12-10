import { Controller, Get } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { Public } from "../common/auth.guard";
import { PrismaService } from "../prisma/prisma.service";

@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Used by the uptime monitor and by the web app's "waking up" loader. */
  @Public()
  @SkipThrottle()
  @Get()
  async health() {
    const started = Date.now();
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: "ok", db: "ok", dbLatencyMs: Date.now() - started, uptimeS: Math.round(process.uptime()) };
  }
}
