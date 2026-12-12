import { Controller, Get, NotFoundException, Param, Query, Res } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import type { Response } from "express";
import { Public } from "../common/auth.guard";
import { inlineSafe } from "./attachments.service";
import { StorageService } from "./storage.service";

/**
 * Serves attachments kept in Postgres. Public, but every URL is HMAC-signed and expires
 * within the hour, exactly like an S3 presigned URL. Uploads come from users, so responses
 * are sandboxed and never sniffed; anything that isn't a raster image (SVG included) is a download.
 */
@ApiExcludeController()
@Controller("files")
export class FilesController {
  constructor(private readonly storage: StorageService) {}

  @Public()
  @SkipThrottle()
  @Get(":key")
  async get(@Param("key") key: string, @Query() q: Record<string, string>, @Res() res: Response) {
    const f = await this.storage.readSigned(key, q);
    if (!f) throw new NotFoundException("Link expired or invalid");
    const inline = f.inline && inlineSafe(f.contentType);
    res.set({
      "Content-Type": f.contentType,
      "Content-Length": String(f.data.length),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    res.end(Buffer.from(f.data));
  }
}
