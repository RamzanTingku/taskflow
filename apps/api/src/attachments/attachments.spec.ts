import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { isDesignUrl, mimeFor, previewKind } from "@taskflow/shared";
import { describe, expect, it, vi } from "vitest";
import { AttachmentsController } from "./attachments.controller";
import { ALLOWED, AttachmentsService, inlineSafe } from "./attachments.service";

describe("file types", () => {
  it("trusts the extension over generic types", () => {
    expect(mimeFor("brief.md", "application/octet-stream")).toBe("text/markdown");
    expect(mimeFor("home.dc.html", "text/markdown")).toBe("text/html"); // what Rally's sync sends
    expect(mimeFor("logo.svg", "")).toBe("image/svg+xml");
    expect(mimeFor("shot.png", "image/png")).toBe("image/png");
    expect(mimeFor("notes", "")).toBe("application/octet-stream");
  });

  it("picks the viewer by extension, then type", () => {
    expect(previewKind("Home.DC.HTML", "text/markdown")).toBe("html");
    expect(previewKind("README.md", "text/plain")).toBe("markdown");
    expect(previewKind("logo.svg", "image/svg+xml")).toBe("svg");
    expect(previewKind("photo", "image/jpeg")).toBe("image");
    expect(previewKind("data.json", "application/json")).toBe("text");
    expect(previewKind("spec.pdf", "application/pdf")).toBeNull();
    expect(previewKind("archive.zip", "application/zip")).toBeNull();
  });

  it("accepts markdown, SVG and HTML, but only shows rasters inline from a URL", () => {
    for (const t of ["text/markdown", "text/html", "image/svg+xml", "image/png"]) expect(ALLOWED.test(t)).toBe(true);
    expect(ALLOWED.test("application/x-msdownload")).toBe(false);
    expect(inlineSafe("image/png")).toBe(true);
    expect(inlineSafe("image/svg+xml")).toBe(false);
    expect(inlineSafe("text/html")).toBe(false);
  });

  it("recognises Claude design links only", () => {
    expect(isDesignUrl("https://claude.ai/artifact/Dw2ekQLzUJftR63MS3Wvc1")).toBe(true);
    expect(isDesignUrl("https://claude.ai/public/artifacts/abc-123")).toBe(true);
    expect(isDesignUrl("https://claude.ai/chat/abc")).toBe(false);
    expect(isDesignUrl("http://claude.ai/artifact/x")).toBe(false);
    expect(isDesignUrl("https://claude.ai.evil.com/artifact/x")).toBe(false);
  });
});

describe("attachment content", () => {
  const row = { id: "a1", taskId: "t1", name: "brief.md", mimeType: "text/markdown", storageKey: "p/t/k-brief.md" };
  const make = (opts: { row?: typeof row | null; deny?: boolean; data?: Uint8Array | null } = {}) => {
    const prisma = { attachment: { findUnique: vi.fn().mockResolvedValue(opts.row === undefined ? row : opts.row) } };
    const access = {
      requireTask: vi.fn().mockImplementation(async () => {
        if (opts.deny) throw new ForbiddenException();
        return {};
      }),
    };
    const storage = { read: vi.fn().mockResolvedValue(opts.data === undefined ? new TextEncoder().encode("# Hi") : opts.data) };
    const svc = new AttachmentsService(prisma as never, access as never, storage as never, {} as never, {} as never);
    return { svc, access, storage };
  };

  it("checks view access on the ticket before reading the file", async () => {
    const { svc, access, storage } = make();
    const f = await svc.content("u1", "a1");
    expect(access.requireTask).toHaveBeenCalledWith("u1", "t1", "view");
    expect(new TextDecoder().decode(f.data)).toBe("# Hi");
    expect(storage.read).toHaveBeenCalledWith("p/t/k-brief.md");
  });

  it("never reads the file for someone without access", async () => {
    const { svc, storage } = make({ deny: true });
    await expect(svc.content("u2", "a1")).rejects.toBeInstanceOf(ForbiddenException);
    expect(storage.read).not.toHaveBeenCalled();
  });

  it("404s for a missing attachment or object", async () => {
    await expect(make({ row: null }).svc.content("u1", "x")).rejects.toBeInstanceOf(NotFoundException);
    await expect(make({ data: null }).svc.content("u1", "a1")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("serves it as a sandboxed, non-sniffed, uncached download", async () => {
    const { svc } = make({ row: { ...row, name: "home.dc.html", mimeType: "text/html" } });
    const res = { set: vi.fn(), end: vi.fn() };
    await new AttachmentsController(svc).content({ id: "u1" } as never, "a1", res as never);
    const h = res.set.mock.calls[0]![0] as Record<string, string>;
    expect(h["Content-Type"]).toBe("text/html");
    expect(h["Content-Disposition"]).toMatch(/^attachment;/);
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Content-Security-Policy"]).toContain("sandbox");
    expect(h["Cache-Control"]).toContain("no-store");
  });
});
