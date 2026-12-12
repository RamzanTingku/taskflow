"use client";
import { previewKind, type AttachmentDTO } from "@taskflow/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiBlob } from "@/lib/api";
import { DESIGN_SANDBOX, designSrcDoc, renderMarkdown, sanitizeSvg } from "@/lib/preview";
import { ErrorPanel, Loading, Modal } from "./ui";

/** Whether the ticket drawer opens this attachment in-app (otherwise it downloads). */
export const canPreview = (a: AttachmentDTO) => previewKind(a.name, a.mimeType) !== null;

/** The file's bytes through the authenticated API (never a public or same-origin URL). */
function useContent(a: AttachmentDTO, enabled: boolean) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    setError(null);
    setBlob(null);
    apiBlob(`/attachments/${a.id}/content`).then(setBlob, setError);
  }, [a.id]);
  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);
  return { blob, error, retry: load };
}

/** An object URL for an SVG, shown only through <img>, where SVG can't run script or fetch anything. */
function useSvgUrl(blob: Blob | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(new Blob([blob], { type: "image/svg+xml" }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** Thumbnail for an SVG attachment (its signed URL is a download, so it's fetched with the token). */
export function SvgThumb({ a }: { a: AttachmentDTO }) {
  const { blob } = useContent(a, true);
  const url = useSvgUrl(blob);
  return url ? <img src={url} alt="" style={{ objectFit: "contain", padding: 6 }} /> : <>svg</>;
}

export function AttachmentViewer({ a, onClose }: { a: AttachmentDTO; onClose: () => void }) {
  const kind = previewKind(a.name, a.mimeType);
  const { blob, error, retry } = useContent(a, kind !== "image" && kind !== null);
  const download = (
    <a className="btn btn--ink" href={a.url} target="_blank" rel="noopener noreferrer">
      {kind === "image" ? "Open original" : "Download"}
    </a>
  );
  return (
    <Modal title={a.name} onClose={onClose} footer={download} wide={kind === "markdown" ? "full" : kind !== "image" || undefined}>
      {kind === "image" ? (
        <Lightbox src={a.url} alt={a.name} />
      ) : error != null ? (
        <ErrorPanel inline error={error} title="Couldn't open this file" onRetry={retry} />
      ) : !blob ? (
        <Loading label={`Opening ${a.name}`} />
      ) : kind === "markdown" ? (
        <MarkdownView blob={blob} />
      ) : kind === "html" ? (
        <DesignFrame blob={blob} title={a.name} />
      ) : kind === "svg" ? (
        <SvgView blob={blob} alt={a.name} />
      ) : (
        <TextView blob={blob} />
      )}
    </Modal>
  );
}

/** Fits the modal; click to see it at full size. */
function Lightbox({ src, alt }: { src: string; alt: string }) {
  const [zoom, setZoom] = useState(false);
  return (
    <div className={`lightbox${zoom ? " lightbox--zoom" : ""}`}>
      <img src={src} alt={alt} onClick={() => setZoom((z) => !z)} title={zoom ? "Click to fit" : "Click for full size"} />
    </div>
  );
}

function SvgView({ blob, alt }: { blob: Blob; alt: string }) {
  const url = useSvgUrl(blob);
  return url ? <Lightbox src={url} alt={alt} /> : null;
}

function useText(blob: Blob) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void blob.text().then((t) => live && setText(t));
    return () => {
      live = false;
    };
  }, [blob]);
  return text;
}

function TextView({ blob }: { blob: Blob }) {
  const text = useText(blob);
  return <pre className="text-preview">{text}</pre>;
}

let mermaidSeq = 0;

/** Rendered, sanitised markdown. ```mermaid blocks become diagrams (mermaid loads only when needed). */
function MarkdownView({ blob }: { blob: Blob }) {
  const text = useText(blob);
  const ref = useRef<HTMLDivElement>(null);
  const [html, setHtml] = useState("");
  useEffect(() => {
    if (text !== null) setHtml(renderMarkdown(text));
  }, [text]);
  useEffect(() => {
    const blocks = [...(ref.current?.querySelectorAll<HTMLElement>("pre > code.language-mermaid") ?? [])];
    if (!blocks.length) return;
    let live = true;
    void import("mermaid").then(async ({ default: mermaid }) => {
      // Plain SVG labels (no HTML in foreignObject), so the second sanitising pass keeps them.
      mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "neutral", htmlLabels: false, flowchart: { htmlLabels: false } });
      for (const code of blocks) {
        try {
          const { svg } = await mermaid.render(`mmd-${++mermaidSeq}`, code.textContent ?? "");
          if (!live) return;
          const fig = document.createElement("div");
          fig.className = "mermaid";
          fig.innerHTML = sanitizeSvg(svg);
          code.parentElement?.replaceWith(fig);
        } catch {
          code.parentElement?.classList.add("mermaid-error"); // left as source, so nothing is lost
        }
      }
    });
    return () => {
      live = false;
    };
  }, [html]);
  if (text === null) return <Loading label="Rendering" />;
  return <div ref={ref} className="md" dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * An HTML design page in a sandboxed iframe: scripts run, but in an opaque origin, so they
 * can't reach the app, its storage or the user's token; a CSP blocks network requests and forms.
 */
function DesignFrame({ blob, title }: { blob: Blob; title: string }) {
  const text = useText(blob);
  if (text === null) return <Loading label="Rendering" />;
  return <iframe className="design-frame" title={title} sandbox={DESIGN_SANDBOX} referrerPolicy="no-referrer" srcDoc={designSrcDoc(text)} />;
}
