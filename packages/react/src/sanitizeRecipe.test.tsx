import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import DOMPurify from "dompurify";
import { render } from "@testing-library/react";
import { EMBED_FRAME_HOSTS, renderEmbeds } from "@skyscribe-sdk/core";
import { ScribeContent } from "./ScribeContent.js";

// The DOMPurify configuration on sdk.skyscribe.app's "Rendering other
// accounts' Documents" page (ADR 0006), run exactly as the page prints it,
// so the documented recipe is tested, not a copy of it.
const page = readFileSync(resolve(__dirname, "../../../apps/docs/app/content/guides/other-accounts.mdx"), "utf8");
const recipe = page.split("## A sanitiser that keeps Embeds")[1].match(/```ts\n([\s\S]*?)```/)![1];
const body = ts
  .transpileModule(recipe.replace(/^import .*$/gm, "").replace(/^export /gm, ""), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  })
  .outputText;
const sanitizeDocument = new Function("DOMPurify", "EMBED_FRAME_HOSTS", `${body}\nreturn sanitizeDocument;`)(
  DOMPurify,
  EMBED_FRAME_HOSTS,
) as (html: string) => string;

const live = (html: string) => {
  const { container } = render(<ScribeContent html={html} sanitize={sanitizeDocument} />);
  return container;
};

// Payloads from the security audits (skyscribe-site C2/C3, SDK C3), plus
// the usual suspects.
const ATTACKS: Record<string, string> = {
  figure_in_attribute_onerror: `<p title="<figure data-embed='link'><img src=x onerror=alert(1)>">x</p></figure>`,
  figure_in_attribute_refresh: `<p title="<figure data-embed='link'><meta http-equiv=refresh content='0;url=https://other.invalid/'>">x</p></figure>`,
  figure_in_attribute_style: `<p title="<figure data-embed='link'><style>body{display:none}</style>">x</p></figure>`,
  raw_text_xmp: `<xmp><img src=x onerror=alert(1)><script>alert(1)</script></xmp>`,
  raw_text_noembed: `<noembed><img src=x onerror=alert(1)></noembed>`,
  script: `<script>alert(1)</script>`,
  javascript_link: `<a href="javascript:alert(1)">x</a>`,
  foreign_iframe: `<iframe src="https://other.invalid/"></iframe>`,
  srcdoc_iframe: `<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" srcdoc="<script>alert(1)</script>"></iframe>`,
  svg_onload: `<svg onload=alert(1)></svg>`,
};

describe("the documented DOMPurify configuration (ADR 0006)", () => {
  for (const [name, html] of Object.entries(ATTACKS)) {
    it(`leaves nothing live from ${name}`, () => {
      const out = live(html);
      expect(out.querySelector("script, meta, style")).toBeNull();
      expect(out.querySelector("[onerror], [onload], [srcdoc]")).toBeNull();
      expect(out.querySelector('a[href^="javascript:"]')).toBeNull();
      for (const frame of out.querySelectorAll("iframe")) {
        expect(EMBED_FRAME_HOSTS as readonly string[]).toContain(new URL(frame.src).origin);
      }
    });
  }

  it("keeps a Poster, with its link, style and thumbnail", () => {
    const out = live(
      '<figure data-embed="youtube"><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"><img src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg">Video</a></figure>',
    );
    const poster = out.querySelector<HTMLAnchorElement>("a.scribe-embed-poster");
    expect(poster?.href).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(poster?.getAttribute("style")).toContain("aspect-ratio");
    expect(out.querySelector("img.scribe-embed-poster-image")).not.toBeNull();
  });

  it("keeps a player and the attributes it needs", () => {
    const html = renderEmbeds(
      '<figure data-embed="youtube"><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">Video</a></figure>',
      { clickToLoad: false },
    );
    const frame = live(html).querySelector("iframe");
    expect(frame?.src).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
    expect(frame?.hasAttribute("allowfullscreen")).toBe(true);
    expect(frame?.getAttribute("allow")).toBeTruthy();
  });
});
