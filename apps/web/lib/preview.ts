import DOMPurify from "dompurify";
import { marked } from "marked";

/**
 * Safe HTML for an uploaded markdown file. Uploads come from other people, so everything
 * marked produces goes through DOMPurify: no scripts, no event handlers, no javascript: links.
 * Links open in a new tab without an opener; images only from https: or data:.
 */
export function renderMarkdown(source: string): string {
  const html = marked.parse(source, { async: false, gfm: true });
  const purify = DOMPurify(window);
  purify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A" && node.hasAttribute("href")) {
      const href = node.getAttribute("href") ?? "";
      if (href.startsWith("#")) return; // in-page anchors stay put
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
    if (node.tagName === "IMG") {
      const src = node.getAttribute("src") ?? "";
      if (!/^(https:|data:image\/)/i.test(src)) node.removeAttribute("src");
    }
  });
  return purify.sanitize(html, { FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select"], FORBID_ATTR: ["style"] });
}

/** Mermaid's SVG, cleaned again before it goes into the page. */
export function sanitizeSvg(svg: string): string {
  return DOMPurify(window).sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } });
}

/**
 * What an HTML design page may do inside its sandboxed iframe (which has no same-origin access,
 * so its scripts can never see the app, its storage or the user's token): run its own scripts
 * and load styles, fonts and images, but make no network requests and submit no forms.
 */
export const DESIGN_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' https: blob: data:",
  "style-src 'unsafe-inline' https:",
  "img-src https: data: blob:",
  "font-src https: data:",
  "media-src https: data: blob:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

/** The design page with the CSP as its very first element (after the doctype, so standards mode holds). */
export function designSrcDoc(html: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${DESIGN_CSP}">`;
  const doctype = /^﻿?\s*<!doctype[^>]*>/i.exec(html);
  return doctype ? doctype[0] + meta + html.slice(doctype[0].length) : meta + html;
}

/** The sandbox for design iframes. Never add allow-same-origin: with allow-scripts it undoes the sandbox. */
export const DESIGN_SANDBOX = "allow-scripts";
