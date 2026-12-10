import { Global, Module } from "@nestjs/common";
import { AttachmentsController } from "./attachments.controller";
import { AttachmentsService } from "./attachments.service";
import { StorageService } from "./storage.service";

@Global()
@Module({ controllers: [AttachmentsController], providers: [StorageService, AttachmentsService], exports: [AttachmentsService, StorageService] })
export class AttachmentsModule {}
