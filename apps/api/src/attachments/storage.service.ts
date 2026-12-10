import { CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Injectable, Logger, OnModuleInit, ServiceUnavailableException } from "@nestjs/common";

/**
 * S3-compatible object storage: MinIO locally, Cloudflare R2 / AWS S3 in production.
 * Objects are private; clients get short-lived signed URLs.
 */
@Injectable()
export class StorageService implements OnModuleInit {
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

  get enabled() {
    return !!this.client;
  }

  async onModuleInit() {
    if (!this.client) return this.log.warn("S3_ENDPOINT not set: attachments disabled");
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
    if (!this.client) throw new ServiceUnavailableException("File storage is not configured");
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
  }

  async remove(key: string) {
    await this.client?.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async url(key: string, name: string, inline: boolean) {
    if (!this.signer) return "";
    const disposition = `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`;
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentDisposition: disposition }), { expiresIn: 3600 });
  }
}
