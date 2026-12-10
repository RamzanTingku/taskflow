import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MailService, parseFrom } from "./mail.service";

describe("parseFrom", () => {
  it("splits a display name from the address", () => {
    expect(parseFrom("TaskFlow <hi@example.com>")).toEqual({ name: "TaskFlow", email: "hi@example.com" });
    expect(parseFrom('"Task Flow" <hi@example.com>')).toEqual({ name: "Task Flow", email: "hi@example.com" });
  });
  it("accepts a bare address", () => {
    expect(parseFrom(" hi@example.com ")).toEqual({ email: "hi@example.com" });
  });
});

describe("MailService drivers", () => {
  const env = { ...process.env };
  const fetchMock = vi.fn();
  beforeEach(() => {
    for (const k of ["BREVO_API_KEY", "RESEND_API_KEY", "SMTP_URL", "MAIL_FROM"]) delete process.env[k];
    fetchMock.mockReset().mockResolvedValue(new Response("{}", { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    process.env = { ...env };
    vi.unstubAllGlobals();
  });

  it("is off with nothing configured", async () => {
    const m = new MailService();
    expect(m.enabled).toBe(false);
    await m.send("a@b.c", "s", "t");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends through Brevo's API with a parsed sender", async () => {
    process.env.BREVO_API_KEY = "xkeysib-test";
    process.env.MAIL_FROM = "TaskFlow <me@gmail.com>";
    await new MailService().send("to@example.com", "Hello", "Body");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(init.headers["api-key"]).toBe("xkeysib-test");
    expect(JSON.parse(init.body)).toEqual({ sender: { name: "TaskFlow", email: "me@gmail.com" }, to: [{ email: "to@example.com" }], subject: "Hello", textContent: "Body" });
  });

  it("sends through Resend's API", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.MAIL_FROM = "TaskFlow <no-reply@mydomain.com>";
    await new MailService().send("to@example.com", "Hello", "Body");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.authorization).toBe("Bearer re_test");
    expect(JSON.parse(init.body)).toMatchObject({ from: "TaskFlow <no-reply@mydomain.com>", to: ["to@example.com"] });
  });

  it("prefers the HTTPS API over SMTP, and never throws when the provider refuses", async () => {
    process.env.SMTP_URL = "smtp://localhost:1026";
    process.env.BREVO_API_KEY = "bad";
    fetchMock.mockResolvedValue(new Response("unauthorized", { status: 401 }));
    await expect(new MailService().send("to@example.com", "s", "t")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toContain("brevo");
  });
});
