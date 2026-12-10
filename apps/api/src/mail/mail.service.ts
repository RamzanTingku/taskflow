import { Global, Injectable, Logger, Module, type OnApplicationBootstrap } from "@nestjs/common";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Sends email through the first one configured:
 * - BREVO_API_KEY: Brevo's HTTPS API. Works without owning a domain (verify a single sender).
 * - RESEND_API_KEY: Resend's HTTPS API. Needs a verified domain to email anyone but yourself.
 * - SMTP_URL: any SMTP server (Mailpit in docker compose).
 * The HTTPS APIs exist because free hosts (Render) block the SMTP ports 25/465/587.
 * With none configured it only logs, and the app hides features that need email.
 */
type Driver = { kind: "brevo"; key: string } | { kind: "resend"; key: string } | { kind: "smtp"; transport: Transporter } | null;

/** "TaskFlow <hi@x.com>" or "hi@x.com" → { name, email } */
export function parseFrom(from: string): { name?: string; email: string } {
  const m = from.trim().match(/^(.*?)\s*<([^>]+)>$/);
  if (!m) return { email: from.trim() };
  const name = m[1].replace(/^"|"$/g, "").trim();
  return { ...(name && { name }), email: m[2].trim() };
}

function pickDriver(env: NodeJS.ProcessEnv): Driver {
  if (env.BREVO_API_KEY?.trim()) return { kind: "brevo", key: env.BREVO_API_KEY.trim() };
  if (env.RESEND_API_KEY?.trim()) return { kind: "resend", key: env.RESEND_API_KEY.trim() };
  if (env.SMTP_URL?.trim()) return { kind: "smtp", transport: nodemailer.createTransport(env.SMTP_URL.trim()) };
  return null;
}

@Injectable()
export class MailService implements OnApplicationBootstrap {
  private readonly log = new Logger(MailService.name);
  private readonly driver: Driver = pickDriver(process.env);
  private readonly from = process.env.MAIL_FROM?.trim() || "TaskFlow <no-reply@taskflow.dev>";

  /** False when nothing is configured: no email can actually be delivered. */
  get enabled() {
    return !!this.driver;
  }

  /** Says in the logs, at start-up, whether email will work, instead of failing silently later. */
  async onApplicationBootstrap() {
    const d = this.driver;
    if (!d) return this.log.log("Email off: set BREVO_API_KEY, RESEND_API_KEY or SMTP_URL to turn it on");
    if (!process.env.MAIL_FROM && d.kind !== "smtp") this.log.warn("MAIL_FROM is not set: the provider will reject the default sender");
    try {
      if (d.kind === "smtp") await d.transport.verify();
      if (d.kind === "brevo") {
        const r = await fetch("https://api.brevo.com/v3/account", { headers: { "api-key": d.key, accept: "application/json" } });
        if (!r.ok) throw new Error(`Brevo rejected the API key (HTTP ${r.status})`);
      }
      this.log.log(`Email on via ${d.kind}, sending as ${this.from}`);
    } catch (e) {
      this.log.error(`Email is configured (${d.kind}) but not working: ${(e as Error).message}`);
    }
  }

  async send(to: string, subject: string, text: string) {
    const d = this.driver;
    if (!d) {
      this.log.log(`(no email) to=${to} subject="${subject}"`);
      return;
    }
    try {
      if (d.kind === "smtp") {
        await d.transport.sendMail({ from: this.from, to, subject, text });
      } else if (d.kind === "brevo") {
        const sender = parseFrom(this.from);
        await this.post("https://api.brevo.com/v3/smtp/email", { "api-key": d.key }, { sender, to: [{ email: to }], subject, textContent: text });
      } else {
        await this.post("https://api.resend.com/emails", { authorization: `Bearer ${d.key}` }, { from: this.from, to: [to], subject, text });
      }
    } catch (e) {
      // Never fail the request that triggered the email (sign-up, invite…); the log says why.
      this.log.error(`Email to ${to} failed (${d.kind}): ${(e as Error).message}`);
    }
  }

  private async post(url: string, auth: Record<string, string>, body: unknown) {
    const r = await fetch(url, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
