import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { MAX_UPLOAD_BYTES, mimeFor, ticketRef, WS, type AttachmentDTO } from "@taskflow/shared";
import { randomBytes } from "node:crypto";
import type { Attachment, User } from "@prisma/client";
import { AccessService } from "../common/access.service";
import { taskInclude, toTask, toUser, userSelect } from "../common/mappers";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { StorageService } from "./storage.service";

/**
 * Accepted types: images (incl. camera HEIC and SVG), PDFs, office docs, text, markdown,
 * HTML design pages, archives. SVG and HTML are never served inline from a URL: the web app
 * fetches them with the user's token and shows them in an <img> or a sandboxed iframe.
 */
export const ALLOWED = /^(image\/(png|jpe?g|gif|webp|heic|heif|svg\+xml)|application\/(pdf|zip|json|msword|vnd\.openxmlformats-officedocument\.[\w.]+|vnd\.ms-excel)|text\/(plain|csv|markdown|html))$/;

/** Raster images only: a signed URL may show these inline. Never SVG (it can carry script). */
export const inlineSafe = (mime: string) => /^image\/(png|jpe?g|gif|webp|heic|heif)$/.test(mime);

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly storage: StorageService,
    private readonly rt: RealtimeGateway,
    private readonly notify: NotificationsService,
  ) {}

  async toDTO(a: Attachment & { uploader: Pick<User, "id" | "email" | "name" | "avatarUrl"> }): Promise<AttachmentDTO> {
    const isImage = a.mimeType.startsWith("image/");
    return {
      id: a.id,
      taskId: a.taskId,
      name: a.name,
      mimeType: a.mimeType,
      size: a.size,
      isImage,
      url: await this.storage.url(a.storageKey, a.name, inlineSafe(a.mimeType)),
      uploadedBy: toUser(a.uploader),
      createdAt: a.createdAt.toISOString(),
    };
  }

  async list(taskId: string) {
    const rows = await this.prisma.attachment.findMany({ where: { taskId }, orderBy: { createdAt: "asc" }, include: { uploader: { select: userSelect } } });
    return Promise.all(rows.map((r) => this.toDTO(r)));
  }

  async upload(userId: string, taskId: string, file: Express.Multer.File | undefined) {
    const { project } = await this.access.requireTask(userId, taskId, "edit");
    if (!file) throw new BadRequestException("No file");
    if (file.size > MAX_UPLOAD_BYTES) throw new BadRequestException("File is larger than 15 MB");
    const name = (Buffer.from(file.originalname, "latin1").toString("utf8") || "upload").slice(0, 120);
    const mimeType = mimeFor(name, file.mimetype);
    if (!ALLOWED.test(mimeType)) throw new BadRequestException(`Files of type ${mimeType} aren't allowed`);
    const key = `${project.id}/${taskId}/${randomBytes(8).toString("hex")}-${name.replace(/[^\w.-]+/g, "_")}`;
    await this.storage.put(key, file.buffer, mimeType);
    const row = await this.prisma.attachment.create({
      data: { taskId, uploaderId: userId, name, mimeType, size: file.size, storageKey: key },
      include: { uploader: { select: userSelect } },
    });
    const dto = await this.toDTO(row);
    this.rt.toProject(project.id, WS.ATTACHMENT_CREATED, dto);
    const task = await this.prisma.task.findUniqueOrThrow({ where: { id: taskId }, include: taskInclude });
    this.rt.toProject(project.id, WS.TASK_UPDATED, toTask(task));
    if (task.assigneeId) {
      await this.notify.send([task.assigneeId], {
        type: "ATTACHED",
        actorId: userId,
        title: `${dto.uploadedBy.name} attached ${dto.isImage ? "a photo" : "a file"}`,
        body: `${ticketRef(project.key, task.number)} · ${name}`,
        projectId: project.id,
        taskId,
      });
    }
    return dto;
  }

  /** The file's bytes for an in-app preview, for anyone who can view the ticket. */
  async content(userId: string, id: string) {
    const a = await this.prisma.attachment.findUnique({ where: { id } });
    if (!a) throw new NotFoundException("Attachment not found");
    await this.access.requireTask(userId, a.taskId, "view");
    const data = await this.storage.read(a.storageKey);
    if (!data) throw new NotFoundException("File not found");
    return { name: a.name, mimeType: a.mimeType, data };
  }

  async remove(userId: string, id: string) {
    const a = await this.prisma.attachment.findUniqueOrThrow({ where: { id } });
    const { project } = await this.access.requireTask(userId, a.taskId, "edit");
    await this.prisma.attachment.delete({ where: { id } });
    await this.storage.remove(a.storageKey).catch(() => {});
    this.rt.toProject(project.id, WS.ATTACHMENT_DELETED, { id, taskId: a.taskId });
    const task = await this.prisma.task.findUniqueOrThrow({ where: { id: a.taskId }, include: taskInclude });
    this.rt.toProject(project.id, WS.TASK_UPDATED, toTask(task));
  }
}
