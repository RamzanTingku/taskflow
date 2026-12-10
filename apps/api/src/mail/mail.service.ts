import { Global, Injectable, Logger, Module } from "@nestjs/common";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Sends email through SMTP_URL (Mailpit in docker compose, any SMTP provider in prod).
 * Without SMTP_URL it logs instead, and invite links are still shown to admins in the app.
 */
@Injectable()
export class MailService {
  private readonly log = new Logger(MailService.name);
  private readonly transport: Transporter | null = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;

  /** False when no SMTP server is configured: nothing can actually be delivered. */
  get enabled() {
    return !!this.transport;
  }

  async send(to: string, subject: string, text: string) {
    if (!this.transport) {
      this.log.log(`(no SMTP) to=${to} subject="${subject}"`);
      return;
    }
    try {
      await this.transport.sendMail({ from: process.env.MAIL_FROM ?? "TaskFlow <no-reply@taskflow.dev>", to, subject, text });
    } catch (e) {
      this.log.warn(`mail failed: ${(e as Error).message}`);
    }
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
