import { describe, it, expect } from "vitest";
import { blockContentToHtml } from "./index.js";
import { convert } from "./testing.js";

// Articles built to slow down or crash a converter. The limits are far
// above any real article's (limits.ts).

const AUTHOR = { did: "did:plc:author", pds: "https://pds.test" };
const leaflet = (...blocks: unknown[]) => ({ $type: "pub.leaflet.content", pages: [{ blocks: blocks.map((block) => ({ block })) }] });
const text = (plaintext: string, facets: unknown[] = []) => ({ $type: "x.block.text", plaintext, facets });
const count = (html: string, tag: string) => html.split(`<${tag}>`).length - 1;

// Each level holds "Level n", then the next level.
const NESTED = {
  "Leaflet lists": (levels: number) => {
    let children: unknown[] = [];
    for (let n = levels; n > 0; n--) children = [{ content: text(`Level ${n}`), children }];
    return leaflet({ $type: "x.block.unorderedList", children });
  },
  "Leaflet lists, ordered inside unordered": (levels: number) => {
    let item: object = {};
    for (let n = levels; n > 0; n--) item = { content: text(`Level ${n}`), [n % 2 ? "orderedListChildren" : "unorderedListChildren"]: [item] };
    return leaflet({ $type: "x.block.unorderedList", children: [item] });
  },
  "pckt lists": (levels: number) => {
    let content: unknown[] = [];
    for (let n = levels; n > 0; n--) content = [text(`Level ${n}`), { $type: "x.block.bulletList", content: [{ content }] }];
    return { $type: "blog.pckt.content", items: content };
  },
  "pckt quotes": (levels: number) => {
    let content: unknown[] = [];
    for (let n = levels; n > 0; n--) content = [text(`Level ${n}`), { $type: "x.block.blockquote", content }];
    return { $type: "blog.pckt.content", items: content };
  },
  "pckt tables": (levels: number) => {
    let content: unknown[] = [];
    for (let n = levels; n > 0; n--) content = [text(`Level ${n}`), { $type: "x.block.table", content: [{ content: [{ content }] }] }];
    return { $type: "blog.pckt.content", items: content };
  },
  "Offprint lists": (levels: number) => {
    let children: unknown[] = [];
    for (let n = levels; n > 0; n--) children = [{ content: text(`Level ${n}`), children }];
    return { $type: "app.offprint.content", items: [{ $type: "x.block.taskList", children }] };
  },
  "Offprint quotes": (levels: number) => {
    let content: unknown[] = [];
    for (let n = levels; n > 0; n--) content = [text(`Level ${n}`), { $type: "x.block.blockquote", content }];
    return { $type: "app.offprint.content", items: content };
  },
};

describe("nesting", () => {
  it.each(Object.entries(NESTED))("%s: 3,000 levels are flattened past the limit, with all the text in order", (_, nested) => {
    const { html, counts } = convert(nested(3000));
    expect(html.match(/Level \d+/g)).toEqual(Array.from({ length: 3000 }, (_, i) => `Level ${i + 1}`));
    expect(counts).toEqual({ nesting: 1 });
    expect(Math.max(count(html, "ul"), count(html, "blockquote"), count(html, "table"))).toBeLessThanOrEqual(32);
  });

  it.each(Object.entries(NESTED))("%s: 20 levels are kept", (_, nested) => {
    expect(convert(nested(20)).changes).toEqual([]);
  });

  it("survives as many levels as fit in a body", () => {
    const { html } = convert(NESTED["Leaflet lists"](50_000));
    expect(html).toContain("Level 50000<");
  });

  it("keeps formatting, images and code in what it flattens", () => {
    const deep = (n: number): object =>
      n
        ? { children: [deep(n - 1)] }
        : {
            content: text("bold", [{ index: { byteStart: 0, byteEnd: 4 }, features: [{ $type: "x#bold" }] }]),
            children: [{ content: { $type: "x.block.code", plaintext: "x < 1" } }],
          };
    const { html } = convert(leaflet({ $type: "x.block.unorderedList", children: [deep(40)] }));
    expect(html).toContain("<p><strong>bold</strong><br><pre>x &lt; 1</pre></p>");
  });
});

describe("formatting", () => {
  const bold = (i: number) => ({ index: { byteStart: i, byteEnd: i + 1 }, features: [{ $type: "x#bold" }] });

  it("past the limit in one block is dropped: the text stays, and it's listed", () => {
    const plaintext = "ab".repeat(5000);
    const facets = Array.from({ length: 5000 }, (_, i) => bold(i * 2));
    const { html, counts } = convert(leaflet(text(plaintext, facets), text("c", [bold(0)])));
    expect(html.replace(/<[^>]*>/g, "")).toBe(`${plaintext}c`);
    expect(count(html, "strong")).toBe(1001);
    expect(html.endsWith("<p><strong>c</strong></p>")).toBe(true);
    expect(counts).toEqual({ formatting: 1 });
  });

  it("counts every feature, so one range can't carry thousands", () => {
    const features = [...Array.from({ length: 5000 }, () => ({ $type: "x#sparkle" })), { $type: "x#bold" }];
    const { html, counts } = convert(leaflet(text("Hi", [{ index: { byteStart: 0, byteEnd: 2 }, features }])));
    expect(html).toBe("<p>Hi</p>");
    expect(counts).toEqual({ formatting: 1 });
  });

  it("never costs a footnote its text", () => {
    const facets = Array.from({ length: 20_000 }, (_, i) => ({
      index: { byteStart: i, byteEnd: i + (i % 2) },
      features: [{ $type: "x#footnote", contentPlaintext: `Note ${i}.` }],
    }));
    const { html, counts } = convert(leaflet(text("*".repeat(20_000), facets)));
    expect(counts).toEqual({ footnote: 20_000 });
    expect(html).toContain("<li>Note 0.</li>");
    expect(html).toContain("<li>Note 19999.</li>");
  });

  it("drops a link longer than any real one, keeping its text", () => {
    const link = (length: number) => [
      { index: { byteStart: 0, byteEnd: 2 }, features: [{ $type: "x#link", uri: `https://a.test/${"x".repeat(length)}` }] },
    ];
    expect(convert(leaflet(text("Hi", link(5000))))).toMatchObject({ html: "<p>Hi</p>", counts: { formatting: 1 } });
    expect(convert(leaflet(text("Hi", link(1500)))).html).toContain("<a href=");
  });
});

describe("size", () => {
  it.each([
    ["one long text", () => leaflet(text("x".repeat(5_300_000)))],
    ["many small blocks", () => ({ $type: "app.offprint.content", items: Array.from({ length: 300_000 }, () => text("x")) })],
    ["fields no converter reads", () => ({ ...leaflet(text("Hi")), other: Array.from({ length: 5_300_000 }, () => 0) })],
  ])("over the limit is too large: %s", (_, body) => {
    expect(blockContentToHtml(body(), AUTHOR)).toEqual({ ok: false, reason: "too-large" });
  });

  it("over the limit is too large, even still to load", () => {
    const body = { $type: "blog.pckt.content", blob: {}, other: "x".repeat(5_300_000) };
    expect(blockContentToHtml(body, AUTHOR)).toEqual({ ok: false, reason: "too-large" });
  });

  it("just under it converts", () => {
    expect(convert(leaflet(text("x".repeat(4_900_000)))).html).toHaveLength(4_900_007);
  });

  it("is too large when a modest body would write a huge page", () => {
    // A long link, broken up again and again by short ones: each piece
    // writes the long address out once more.
    const uri = `https://a.test/${"x".repeat(1900)}`;
    const facets = [
      ...Array.from({ length: 499 }, (_, i) => ({
        index: { byteStart: i * 2, byteEnd: i * 2 + 1 },
        features: [{ $type: "x#link", uri: "https://b.test/" }],
      })),
      { index: { byteStart: 0, byteEnd: 1000 }, features: [{ $type: "x#link", uri }] },
    ];
    const body = leaflet(...Array.from({ length: 40 }, () => text("x".repeat(1000), facets)));
    expect(blockContentToHtml(body, AUTHOR)).toEqual({ ok: false, reason: "too-large" });
  });
});
