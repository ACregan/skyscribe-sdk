import { describe, it, expect } from "vitest";
import { blockContentToHtml } from "./index.js";

// Text with formatting, through a Leaflet paragraph. All three formats
// share this code.

const facet = (byteStart: unknown, byteEnd: unknown, ...features: unknown[]) => ({
  index: { byteStart, byteEnd },
  features,
});
const f = (kind: string, fields: object = {}) => ({ $type: `pub.leaflet.richtext.facet#${kind}`, ...fields });

function paragraph(plaintext: string, facets: unknown[] = []): string {
  const block = { $type: "pub.leaflet.blocks.text", plaintext, facets };
  const result = blockContentToHtml(
    { $type: "pub.leaflet.content", pages: [{ blocks: [{ block }] }] },
    { did: "did:plc:author", pds: "https://pds.test" },
  );
  return result.ok ? result.html : result.reason;
}

const NOTES = "<hr><p><strong>Notes</strong></p>";

describe("rich text", () => {
  it("escapes plain text and keeps line breaks", () => {
    expect(paragraph("a < b\nc & d")).toBe("<p>a &lt; b<br>c &amp; d</p>");
  });

  it("applies each formatting feature", () => {
    expect(
      paragraph("B I U S H C", [
        facet(0, 1, f("bold")),
        facet(2, 3, f("italic")),
        facet(4, 5, f("underline")),
        facet(6, 7, f("strikethrough")),
        facet(8, 9, f("highlight", { color: "yellow" })),
        facet(10, 11, f("code")),
      ]),
    ).toBe("<p><strong>B</strong> <em>I</em> <u>U</u> <s>S</s> <mark>H</mark> <code>C</code></p>");
  });

  it("matches features from any app's namespace", () => {
    expect(
      paragraph("one two three", [
        facet(0, 3, { $type: "blog.pckt.richtext.facet#bold" }),
        facet(4, 7, { $type: "app.offprint.richtext.facet#italic" }),
        facet(8, 13, { $type: "app.bsky.richtext.facet#bold" }),
      ]),
    ).toBe("<p><strong>one</strong> <em>two</em> <strong>three</strong></p>");
  });

  it("counts byte offsets in UTF-8, not string positions", () => {
    // "é" is 2 bytes and "😭" is 4, so "bold" starts at byte 10.
    expect(paragraph("é 😭 x bold", [facet(10, 14, f("bold"))])).toBe("<p>é 😭 x <strong>bold</strong></p>");
  });

  it("nests overlapping formats", () => {
    expect(paragraph("abcdef", [facet(0, 4, f("bold")), facet(2, 6, f("italic"))])).toBe(
      "<p><strong>ab</strong><strong><em>cd</em></strong><em>ef</em></p>",
    );
  });

  it("keeps one link across formatting changes inside it", () => {
    expect(
      paragraph("go here now", [facet(0, 11, f("link", { uri: "https://example.com/" })), facet(3, 7, f("bold"))]),
    ).toBe('<p><a href="https://example.com/">go <strong>here</strong> now</a></p>');
  });

  it("links mentions to the Bluesky profile or page they name", () => {
    expect(
      paragraph("@alice @bob site", [
        facet(0, 6, f("didMention", { did: "did:plc:alice" })),
        facet(7, 11, { $type: "app.offprint.richtext.facet#mention", did: "did:plc:bob", handle: "bob.test" }),
        facet(12, 16, { $type: "app.offprint.richtext.facet#webMention", uri: "https://site.test/" }),
      ]),
    ).toBe(
      '<p><a href="https://bsky.app/profile/did:plc:alice">@alice</a> ' +
        '<a href="https://bsky.app/profile/bob.test">@bob</a> ' +
        '<a href="https://site.test/">site</a></p>',
    );
  });

  it("drops links that aren't web addresses", () => {
    expect(paragraph("click", [facet(0, 5, f("link", { uri: "javascript:alert(1)" }))])).toBe("<p>click</p>");
  });

  it("replaces a footnote's marker text with its number (Leaflet)", () => {
    expect(paragraph("A claim* and more", [facet(7, 8, f("footnote", { contentPlaintext: "Source" }))])).toBe(
      `<p>A claim<sup>1</sup> and more</p>${NOTES}<ol><li>Source</li></ol>`,
    );
  });

  it("inserts an empty footnote at its point (pckt)", () => {
    expect(paragraph("The end", [facet(7, 7, f("footnote", { contentPlaintext: "Note" }))])).toBe(
      `<p>The end<sup>1</sup></p>${NOTES}<ol><li>Note</li></ol>`,
    );
  });

  it("leaves unknown features' text as it is, and ignores bad ranges", () => {
    expect(
      paragraph("plain", [facet(0, 5, f("sparkle")), facet("x", 2, f("bold")), facet(3, 99, f("italic"))]),
    ).toBe("<p>pla<em>in</em></p>");
  });
});
