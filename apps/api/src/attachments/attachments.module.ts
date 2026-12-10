import { Global, Module } from "@nestjs/common";
import { AttachmentsController } from "./attachments.controller";
import { AttachmentsService } from "./attachments.service";
import { FilesController } from "./files.controller";
import { StorageService } from "./storage.service";

@Global()
@Module({ controllers: [AttachmentsController, FilesController], providers: [StorageService, AttachmentsService], exports: [AttachmentsService, StorageService] })
export class AttachmentsModule {}
