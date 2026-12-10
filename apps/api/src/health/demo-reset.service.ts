import { Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { seedDemo } from "../demo/demo-data";
import { PrismaService } from "../prisma/prisma.service";

/** Restores the public demo workspace every night so visitors always see clean data. */
@Injectable()
export class DemoResetService implements OnApplicationBootstrap {
  private readonly log = new Logger(DemoResetService.name);
  constructor(private readonly prisma: PrismaService) {}

  /** A fresh production database (e.g. a new Neon branch) gets the demo on first boot. */
  async onApplicationBootstrap() {
    if (process.env.DEMO_SEED_ON_BOOT !== "true") return;
    const has = await this.prisma.user.findUnique({ where: { email: "demo@taskflow.dev" } });
    if (has) return;
    await seedDemo(this.prisma, { reset: false });
    this.log.log("Seeded the demo workspace on first boot");
  }

  @Cron("0 3 * * *")
  async nightly() {
    if (process.env.DEMO_NIGHTLY_RESET !== "true") return;
    await seedDemo(this.prisma, { reset: true });
    this.log.log("Demo workspace reset");
  }
}
