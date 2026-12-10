import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";
import { RedisIoAdapter } from "./realtime/redis-io.adapter";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const log = new Logger("Bootstrap");

  app.enableCors({
    origin: (process.env.CORS_ORIGINS ?? "http://localhost:3000").split(",").map((s) => s.trim()),
    credentials: true,
  });
  app.enableShutdownHooks();

  if (process.env.REDIS_URL) {
    const adapter = new RedisIoAdapter(app);
    try {
      await adapter.connect(process.env.REDIS_URL);
      app.useWebSocketAdapter(adapter);
    } catch (e) {
      log.warn(`Redis unavailable (${(e as Error).message}); using in-memory Socket.IO adapter`);
    }
  }

  const config = new DocumentBuilder()
    .setTitle("TaskFlow API")
    .setDescription("Team project management: workspaces, boards, tasks, real-time updates.")
    .setVersion("0.1.0")
    .addBearerAuth()
    .build();
  SwaggerModule.setup("docs", app, SwaggerModule.createDocument(app, config));

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  log.log(`API on http://localhost:${port} · Swagger at /docs`);
}
bootstrap();
