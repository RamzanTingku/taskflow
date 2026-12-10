import { Controller, Delete, HttpCode, Param, Post, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiConsumes, ApiTags } from "@nestjs/swagger";
import { MAX_UPLOAD_BYTES } from "@taskflow/shared";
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

  @Delete("attachments/:id")
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    return this.svc.remove(u.id, id);
  }
}
