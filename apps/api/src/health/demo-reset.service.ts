import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { seedDemo } from "../demo/demo-data";
import { PrismaService } from "../prisma/prisma.service";

/** Restores the public demo workspace every night so visitors always see clean data. */
@Injectable()
export class DemoResetService {
  private readonly log = new Logger(DemoResetService.name);
  constructor(private readonly prisma: PrismaService) {}

  @Cron("0 3 * * *")
  async nightly() {
    if (process.env.DEMO_NIGHTLY_RESET !== "true") return;
    await seedDemo(this.prisma, { reset: true });
    this.log.log("Demo workspace reset");
  }
}
