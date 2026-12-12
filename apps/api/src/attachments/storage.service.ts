import { CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";

const URL_TTL_S = 3600;
const secret = () => process.env.FILE_URL_SECRET ?? process.env.JWT_ACCESS_SECRET ?? "dev";
const sign = (payload: string) => createHmac("sha256", secret()).update(payload).digest("base64url");

/**
 * Private file storage with short-lived signed URLs, in one of two places:
 * - S3-compatible storage when S3_ENDPOINT is set (SeaweedFS locally, R2 / S3 in production);
 * - otherwise Postgres (StoredFile), served by FilesController behind an HMAC-signed URL.
 *   Fine for a demo on free hosting; use S3 for anything bigger.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  private readonly log = new Logger(StorageService.name);
  private readonly bucket = process.env.S3_BUCKET ?? "taskflow";
  private readonly client: S3Client | null = process.env.S3_ENDPOINT ? StorageService.make(process.env.S3_ENDPOINT) : null;
  /** Signed URLs must use the address browsers reach (e.g. localhost, not the docker hostname). */
  private readonly signer: S3Client | null = process.env.S3_ENDPOINT
    ? StorageService.make(process.env.S3_PUBLIC_ENDPOINT ?? process.env.S3_ENDPOINT)
    : null;

  private static make(endpoint: string) {
    return new S3Client({
      endpoint,
      region: process.env.S3_REGION ?? "auto",
      forcePathStyle: true,
      credentials: { accessKeyId: process.env.S3_ACCESS_KEY ?? "", secretAccessKey: process.env.S3_SECRET_KEY ?? "" },
    });
  }

  get driver(): "s3" | "db" {
    return this.client ? "s3" : "db";
  }

  async onModuleInit() {
    if (!this.client) return this.log.log("S3_ENDPOINT not set: storing attachments in Postgres");
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      try {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
        this.log.log(`Created bucket ${this.bucket}`);
      } catch (e) {
        this.log.warn(`Storage not reachable: ${(e as Error).message}`);
      }
    }
  }

  async put(key: string, body: Buffer, contentType: string) {
    if (!this.client) {
      await this.prisma.storedFile.create({ data: { key, contentType, data: new Uint8Array(body) } });
      return;
    }
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
  }

  async remove(key: string) {
    if (!this.client) {
      await this.prisma.storedFile.deleteMany({ where: { key } });
      return;
    }
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async url(key: string, name: string, inline: boolean) {
    if (!this.signer) {
      const exp = Math.floor(Date.now() / 1000) + URL_TTL_S;
      const d = inline ? "i" : "a";
      const q = new URLSearchParams({ exp: String(exp), d, n: name, sig: sign(`${key}|${exp}|${d}|${name}`) });
      // Render sets RENDER_EXTERNAL_URL itself; elsewhere set API_PUBLIC_URL.
      const base = (process.env.API_PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${process.env.PORT ?? 4000}`).replace(/\/$/, "");
      return `${base}/files/${encodeURIComponent(key)}?${q}`;
    }
    const disposition = `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`;
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentDisposition: disposition }), { expiresIn: URL_TTL_S });
  }

  /** The bytes, for callers that have already checked access. Null when the object is gone. */
  async read(key: string): Promise<Uint8Array | null> {
    if (!this.client) {
      const f = await this.prisma.storedFile.findUnique({ where: { key } });
      return f ? new Uint8Array(f.data) : null;
    }
    try {
      const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return r.Body ? await r.Body.transformToByteArray() : null;
    } catch (e) {
      if ((e as { name?: string }).name === "NoSuchKey") return null;
      throw e;
    }
  }

  /** For FilesController: checks the signature and expiry, then returns the bytes. */
  async readSigned(key: string, q: { exp?: string; d?: string; n?: string; sig?: string }) {
    const { exp, d, n, sig } = q;
    if (!exp || !d || n === undefined || !sig || Number(exp) < Date.now() / 1000) return null;
    const want = Buffer.from(sign(`${key}|${exp}|${d}|${n}`));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    const f = await this.prisma.storedFile.findUnique({ where: { key } });
    return f && { ...f, name: n, inline: d === "i" };
  }
}
