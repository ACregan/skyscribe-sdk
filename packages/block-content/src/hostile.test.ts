// @vitest-environment jsdom
/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { describe, it, expect } from "vitest";
import { EMBED_FRAME_HOSTS, renderEmbeds } from "@skyscribe-sdk/core";
import { blockContentToHtml } from "./index.js";
import { BLOCK_KINDS } from "./testing.js";

// An article written to attack whoever reads it. With rawHtml off, only the
// converter's own elements and attributes may come out, and only web
// addresses, before and after renderEmbeds.

const ELEMENTS = new Set(
  "p h1 h2 h3 h4 h5 h6 blockquote ul ol li pre hr br img a figure strong span em u s mark code sup table tbody tr th td".split(" "),
);
const ATTRIBUTES = new Set("href src alt start role aria-checked data-embed data-embed-ref data-language".split(" "));

const PAYLOADS = [
  "javascript:alert(1)",
  " JaVa\tScRiPt:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "<script>alert(1)</script>",
  "</p></li></pre></figure><img src=x onerror=alert(1)>",
  `"><svg onload=alert(1)>`,
  `x" onmouseover="alert(1)`,
  `x' onmouseover='alert(1)`,
  `https://a.test/"onmouseover="alert(1)`,
  "https://a.test/<script>alert(1)</script>",
  `https://youtu.be/dQw4w9WgXcQ"><script>alert(1)</script>`,
  "https://user:pass@a.test/?q=</a><script>alert(1)</script>",
  `<figure data-embed="youtube"><a href="javascript:alert(1)">x</a></figure>`,
  `</a><iframe src="https://evil.test/"></iframe>`,
  "&lt;script&gt;alert(1)&lt;/script&gt;",
];

const FEATURES = [
  "bold", "italic", "underline", "strikethrough", "highlight", "code", "link", "webMention", "didMention", "mention",
  "atMention", "footnote",
];

/** Every field any block has, all holding the payload. */
function fields(payload: string, facets = true): Record<string, unknown> {
  const blob = { $type: "blob", ref: { $link: payload }, mimeType: payload, size: 1 };
  const post = { uri: `at://${payload.replaceAll("/", "")}/app.bsky.feed.post/${payload.replaceAll("/", "")}`, url: payload };
  const formatting = facets
    ? FEATURES.map((kind, i) => ({
        index: { byteStart: i, byteEnd: i + 3 },
        features: [
          {
            $type: `x#${kind}`, uri: payload, did: payload, handle: payload, href: payload,
            contentPlaintext: payload, contentFacets: fields(payload, false).facets,
          },
        ],
      }))
    : [{ index: { byteStart: 0, byteEnd: 9 }, features: [{ $type: "x#link", uri: payload }] }];
  const strings = Object.fromEntries(
    ["plaintext", "language", "alt", "caption", "src", "url", "title", "description", "tex", "text", "html", "code",
      "emoji", "href", "embedUrl", "level", "start", "startIndex", "checked"].map((name) => [name, payload]),
  );
  return {
    ...strings, facets: formatting, captionFacets: formatting, image: blob, blob, previewImage: blob, preview: blob,
    postRef: post, post, uri: post.uri,
  };
}

function hostileBlock(kind: string, payload: string): Record<string, unknown> {
  const inner = { $type: "x.block.text", ...fields(payload) };
  const item = { $type: "x.block.taskItem", ...fields(payload), content: [inner] };
  return {
    $type: `x.block.${kind}`,
    ...fields(payload),
    attrs: fields(payload),
    images: [fields(payload), fields(payload).image],
    children: [{ content: inner, checked: true, children: [{ content: inner }] }],
    content: kind === "table" ? [{ content: [item] }] : kind.endsWith("List") ? [item] : [inner],
  };
}

const isWeb = (address: string) => /^https?:\/\//.test(new URL(address, "relative:/").href);

// In a page of its own, so nothing loads or runs, and inside a <div>, so
// nothing moves to the <head>.
function parse(html: string): Element {
  const div = document.implementation.createHTMLDocument().createElement("div");
  div.innerHTML = html;
  return div;
}

function check(html: string) {
  for (const element of parse(html).querySelectorAll("*")) {
    expect(ELEMENTS).toContain(element.localName);
    for (const { name, value } of element.attributes) {
      expect(ATTRIBUTES).toContain(name);
      if (name === "href" || name === "src") expect(isWeb(value), value).toBe(true);
    }
  }
}

function checkRendered(html: string) {
  for (const element of parse(renderEmbeds(html)).querySelectorAll("*")) {
    if (element.localName === "iframe") {
      expect(EMBED_FRAME_HOSTS as readonly string[]).toContain(new URL(element.getAttribute("src")!).origin);
    } else {
      expect(ELEMENTS).toContain(element.localName);
    }
    for (const { name, value } of element.attributes) {
      expect(name).not.toMatch(/^on|^srcdoc$/);
      if (name === "href" || name === "src") expect(isWeb(value), value).toBe(true);
    }
  }
}

for (const [$type, { body, kinds }] of Object.entries(BLOCK_KINDS)) {
  describe(`${$type} from someone hostile`, () => {
    it.each(kinds)("%s lets nothing unsafe out", (kind) => {
      for (const payload of PAYLOADS) {
        const result = blockContentToHtml(
          { $type, ...body(hostileBlock(kind, payload)) },
          { did: "did:plc:author", pds: "https://pds.test" },
        );
        if (!result.ok) continue;
        check(result.html);
        checkRendered(result.html);
      }
    });
  });
}

it("the check itself notices what it's looking for", () => {
  for (const html of ["<script></script>", '<p onclick="x">', '<a href="javascript:x">', "<iframe></iframe>"]) {
    expect(() => check(html)).toThrow();
  }
});
