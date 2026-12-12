import { describe, expect, it } from "vitest";
import { DESIGN_SANDBOX, designSrcDoc, renderMarkdown, sanitizeSvg } from "./preview";

describe("renderMarkdown", () => {
  it("renders headings, tables, code and links", () => {
    const html = renderMarkdown("# Brief\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet x = 1;\n```\n\n[docs](https://example.com)");
    expect(html).toContain("<h1");
    expect(html).toContain("<table>");
    expect(html).toContain('<code class="language-js">');
    expect(html).toMatch(/<a href="https:\/\/example.com" target="_blank" rel="noopener noreferrer">docs<\/a>/);
  });

  it("strips scripts, handlers and javascript: links", () => {
    const html = renderMarkdown('<script>alert(1)</script><img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) <a href="javascript:alert(1)">y</a>\n\n<iframe src="https://evil"></iframe>');
    expect(html).not.toMatch(/<script|onerror|href="javascript:|<iframe/i);
  });

  it("only keeps https and data images", () => {
    expect(renderMarkdown("![a](http://tracker/p.gif)")).not.toContain("http://tracker");
    expect(renderMarkdown("![a](https://cdn/x.png)")).toContain('src="https://cdn/x.png"');
  });

  it("keeps in-page anchors in the page", () => {
    expect(renderMarkdown("[top](#top)")).not.toContain("_blank");
  });
});

describe("designSrcDoc", () => {
  it("puts the CSP right after the doctype", () => {
    const doc = designSrcDoc("<!DOCTYPE html><html><body>hi</body></html>");
    expect(doc.startsWith('<!DOCTYPE html><meta http-equiv="Content-Security-Policy"')).toBe(true);
    expect(doc).toContain("connect-src 'none'");
  });

  it("prepends it when there's no doctype", () => {
    expect(designSrcDoc("<div>x</div>").startsWith("<meta http-equiv")).toBe(true);
  });

  it("never grants same-origin to the sandbox", () => {
    expect(DESIGN_SANDBOX).not.toContain("allow-same-origin");
  });
});

describe("sanitizeSvg", () => {
  it("keeps shapes and text, drops script and handlers", () => {
    const out = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect onclick="alert(1)" width="5" height="5"/><text>Sign up</text></svg>');
    expect(out).toContain("<rect");
    expect(out).toContain("Sign up");
    expect(out).not.toMatch(/<script|onclick/);
  });
});
