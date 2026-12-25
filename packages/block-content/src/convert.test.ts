import { describe, it, expect } from "vitest";
import { blockContentToHtml } from "./index.js";

const convert = (body: unknown) => blockContentToHtml(body, { did: "did:plc:author", pds: "https://pds.test" });
const page = (...blocks: unknown[]) => ({ blocks: blocks.map((block) => ({ block })) });
const text = { $type: "pub.leaflet.blocks.text", plaintext: "Hi" };

describe("a body that can't be converted", () => {
  it.each([
    ["another format", { $type: "at.markpub.markdown", text: { markdown: "# Hi" } }],
    ["a name every object has", { $type: "constructor" }],
    ["no $type", { pages: [page(text)] }],
    ["a $type that isn't text", { $type: 7 }],
    ["a string", "# Hi"],
    ["a list", [text]],
  ])("is unsupported: %s", (_, body) => {
    expect(convert(body)).toEqual({ ok: false, reason: "unsupported" });
  });

  const blobPages = { $type: "blob", ref: { $link: "cid" }, mimeType: "application/json", size: 9 };
  it.each([
    ["no pages", { $type: "pub.leaflet.content", blobPages }],
    ["an empty list", { $type: "pub.leaflet.content", pages: [], blobPages }],
    ["pckt", { $type: "blog.pckt.content", items: [], blob: blobPages }],
    ["Offprint", { $type: "app.offprint.content", blob: blobPages }],
  ])("is not loaded when its blocks are in a separate file: %s", (_, body) => {
    expect(convert(body)).toEqual({ ok: false, reason: "not-loaded" });
  });

  it("converts the pages it has, even with a separate file", () => {
    expect(convert({ $type: "pub.leaflet.content", pages: [page(text)], blobPages })).toMatchObject({
      ok: true,
      html: "<p>Hi</p>",
    });
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["no pages", { $type: "pub.leaflet.content" }],
    ["no items (pckt)", { $type: "blog.pckt.content", items: [] }],
    ["no items (Offprint)", { $type: "app.offprint.content" }],
    ["no blocks", { $type: "pub.leaflet.content", pages: [page()] }],
    ["only blank text and rules", {
      $type: "pub.leaflet.content",
      pages: [page({ ...text, plaintext: "  \n" }, { $type: "pub.leaflet.blocks.horizontalRule" })],
    }],
  ])("is empty: %s", (_, body) => {
    expect(convert(body)).toEqual({ ok: false, reason: "empty" });
  });
});

describe("a strange body never throws", () => {
  const FORMATS = {
    "pub.leaflet.content": {
      body: (block: unknown) => ({ pages: [page(block)] }),
      kinds: [
        "text", "header", "blockquote", "code", "horizontalRule", "unorderedList", "orderedList", "image",
        "imageGallery", "website", "iframe", "bskyPost", "math", "button", "html", "page", "poll",
      ],
    },
    "blog.pckt.content": {
      body: (block: unknown) => ({ items: [block] }),
      kinds: [
        "text", "heading", "blockquote", "codeBlock", "horizontalRule", "hardBreak", "bulletList", "orderedList",
        "taskList", "table", "image", "website", "iframe", "blueskyEmbed", "gallery",
      ],
    },
    "app.offprint.content": {
      body: (block: unknown) => ({ items: [block] }),
      kinds: [
        "text", "heading", "blockquote", "callout", "codeBlock", "horizontalRule", "bulletList", "orderedList",
        "taskList", "image", "imageGrid", "imageCarousel", "imageDiff", "webBookmark", "webEmbed", "blueskyPost",
        "button", "mathBlock", "signup",
      ],
    },
  };
  const FIELDS = [
    "plaintext", "facets", "level", "language", "children", "startIndex", "image", "images", "alt", "caption",
    "previewImage", "src", "url", "title", "description", "postRef", "tex", "text", "html", "content", "attrs",
    "start", "checked", "code", "emoji", "captionFacets", "href", "embedUrl", "preview", "post",
  ];
  const VALUES: unknown[] = [
    null, 7, true, "", "x", [], {}, [null], [7], [[]], [{}],
    { ref: null }, { ref: {}, mimeType: "a/b" }, { ref: [{ toString: 1 }], mimeType: "a/b" }, { uri: 7 },
    [{ index: null, features: null }], [{ index: { byteStart: 0, byteEnd: 1 }, features: [null, 7, {}] }],
    [{ index: { byteStart: 0, byteEnd: 1 }, features: [{ $type: "x#footnote", contentFacets: [null] }] }],
    [{ content: null, children: 7 }], [{ content: { $type: 7 }, checked: "yes" }], [{ content: [{ content: [null] }] }],
    { src: 7, blob: [], url: {}, language: [], start: "x", previewImage: 7 },
  ];

  for (const [$type, { body, kinds }] of Object.entries(FORMATS)) {
    it.each(kinds)(`${$type} %s, with every field of every wrong type`, (kind) => {
      for (const field of FIELDS) {
        for (const value of VALUES) {
          const block = { $type: `x.block.${kind}`, plaintext: "Hi", [field]: value };
          expect(() => convert({ $type, ...body(block) })).not.toThrow();
        }
      }
    });

    it(`${$type}, with a body of every wrong type`, () => {
      for (const value of VALUES) {
        expect(() => convert({ $type, ...body(value) })).not.toThrow();
        expect(() => convert({ $type, pages: value, items: value, blob: value, blobPages: value })).not.toThrow();
        expect(() => convert({ $type, pages: [{ blocks: value }] })).not.toThrow();
      }
    });
  }
});
