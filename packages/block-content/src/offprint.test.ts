import { describe, it, expect } from "vitest";
import { blob, blobUrl, convert } from "./testing.js";
import offprintRecord from "./__fixtures__/offprint.json";

// The fixture is a real record, written in Offprint as a test article.

const offprint = (...items: unknown[]) => ({ $type: "app.offprint.content", items });
const block = (kind: string, fields: object = {}) => ({ $type: `app.offprint.block.${kind}`, ...fields });

describe("an Offprint article", () => {
  it("converts the test article", () => {
    const { html, counts, images } = convert(offprintRecord.content);
    expect(counts).toEqual({ callout: 1, math: 1 });
    expect(html).toContain(
      "<blockquote><p>💡 A callout box, which SkyScribe has no direct equivalent for.</p></blockquote>",
    );
    expect(html).toContain('<li role="checkbox" aria-checked="true">A finished task</li>');
    expect(html).toContain(
      '<figure data-embed="youtube"><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"><strong>Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)</strong></a></figure>',
    );
    expect(html).toContain(
      '<figure data-embed="link"><a href="https://skyscribe.app/"><strong>SkyScribe</strong><span>Design a site with SkyScribe',
    );
    expect(html).toContain('<figure data-embed="bluesky" data-embed-ref="at://did:plc:');
    expect(images).toHaveLength(1);
  });

  it("keeps image captions and shows buttons as links", () => {
    const { html, counts } = convert(
      offprint(
        block("image", { image: blob("cid9", "image/jpeg"), alt: "Alt", caption: "A caption" }),
        block("button", { href: "https://shop.test/", text: "Buy" }),
      ),
    );
    expect(html).toBe(
      `<p><img src="${blobUrl("cid9")}" alt="Alt"></p><p><em>A caption</em></p>` +
        '<p><a href="https://shop.test/">Buy</a></p>',
    );
    expect(counts).toEqual({ button: 1 });
  });

  it("uses an image's web address when it has no blob", () => {
    const { html, images } = convert(offprint(block("image", { src: "https://cdn.test/a.jpg", alt: "A" })));
    expect(html).toBe('<p><img src="https://cdn.test/a.jpg" alt="A"></p>');
    expect(images).toEqual([]);
  });

  it.each(["imageGrid", "imageCarousel", "imageDiff"])("shows an %s as separate images", (kind) => {
    // An entry is an image block or a bare blob.
    const { html, counts } = convert(offprint(block(kind, { images: [{ image: blob("cid1"), alt: "One" }, blob("cid2")] })));
    expect(html).toBe(
      `<p><img src="${blobUrl("cid1")}" alt="One"></p><p><img src="${blobUrl("cid2")}" alt=""></p>`,
    );
    expect(counts).toEqual({ gallery: 1 });
  });

  it("keeps nested task lists", () => {
    const text = (plaintext: string) => block("text", { plaintext });
    const { html } = convert(
      offprint(
        block("taskList", {
          children: [{ content: text("Parent"), checked: true, children: [{ content: text("Child") }] }],
        }),
      ),
    );
    expect(html).toBe(
      '<ul><li role="checkbox" aria-checked="true">Parent<ul><li role="checkbox" aria-checked="false">Child</li></ul></li></ul>',
    );
  });

  it("lists blocks it can't convert, keeping any text", () => {
    const { html, counts } = convert(offprint(block("signup", { plaintext: "Join" }), block("component")));
    expect(html).toBe("<p>Join</p>");
    expect(counts).toEqual({ unsupportedBlock: 2 });
  });
});
