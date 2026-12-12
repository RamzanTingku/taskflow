import { Controller, Delete, Get, HttpCode, Param, Post, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiConsumes, ApiTags } from "@nestjs/swagger";
import { MAX_UPLOAD_BYTES } from "@taskflow/shared";
import type { Response } from "express";
import { memoryStorage } from "multer";
import { CurrentUser, type AuthUser } from "../common/auth.guard";
import { AttachmentsService } from "./attachments.service";

@ApiTags("attachments")
@ApiBearerAuth()
@Controller()
export class AttachmentsController {
  constructor(private readonly svc: AttachmentsService) {}

  /** multipart/form-data with one `file` field. Photos from the camera, gallery or any file. */
  @Post("tasks/:id/attachments")
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES + 1 } }))
  upload(@CurrentUser() u: AuthUser, @Param("id") id: string, @UploadedFile() file: Express.Multer.File) {
    return this.svc.upload(u.id, id, file);
  }

  /**
   * The raw file, for in-app previews (markdown, SVG, HTML designs). Needs the bearer token
   * and view access to the ticket. Only ever read by fetch(), never rendered by the browser
   * as a page: it's a sandboxed, non-sniffed download if anyone navigates to it.
   */
  @Get("attachments/:id/content")
  async content(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response) {
    const f = await this.svc.content(u.id, id);
    res.set({
      "Content-Type": f.mimeType,
      "Content-Length": String(f.data.length),
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    res.end(Buffer.from(f.data));
  }

  @Delete("attachments/:id")
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    return this.svc.remove(u.id, id);
  }
}
