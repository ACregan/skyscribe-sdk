import { describe, it, expect } from "vitest";
import { blob, blobUrl, convert } from "./testing.js";
import pcktRecord from "./__fixtures__/pckt.json";

// The fixture is a real record, written in pckt as a test post.

const pckt = (...items: unknown[]) => ({ $type: "blog.pckt.content", items });
const block = (kind: string, fields: object = {}) => ({ $type: `blog.pckt.block.${kind}`, ...fields });
const text = (plaintext: string) => block("text", { plaintext });

describe("a pckt article", () => {
  it("converts the test post, tables and footnotes included", () => {
    const { html, counts, images } = convert(pcktRecord.content);
    expect(counts).toEqual({ footnote: 1 });
    expect(html).toContain(
      "<p>Formatting test: <strong>bold</strong>, <em>italic</em>, <u>underlined</u>, <s>struck</s> and <code>inline code</code>.</p>",
    );
    expect(html).toContain("<tr><th>Platform</th><th>Format</th><th>Has tables</th></tr>");
    expect(html).toContain(
      '<li role="checkbox" aria-checked="true">A done task</li><li role="checkbox" aria-checked="false">An open task</li>',
    );
    expect(html).toContain("<p>The end of the pckt test post, with a footnote<sup>1</sup></p>");
    expect(html).toMatch(/<hr><p><strong>Notes<\/strong><\/p><ol><li>This is the footnote text\.<\/li><\/ol>$/);
    expect(images).toHaveLength(1);
  });

  it("uses an image's web address when it has no blob", () => {
    const { html, images } = convert(
      pckt(block("image", { attrs: { src: "https://cdn.test/a.jpg", alt: "A" } })),
    );
    expect(html).toBe('<p><img src="https://cdn.test/a.jpg" alt="A"></p>');
    expect(images).toEqual([]);
  });

  it("prefers an image's blob, and leaves out one with neither", () => {
    const { html, images, counts } = convert(
      pckt(
        block("image", { attrs: { src: "https://cdn.test/a.jpg", blob: blob("cid1") } }),
        block("image", { attrs: { src: "blob:https://pckt.blog/1" } }),
      ),
    );
    expect(html).toBe(`<p><img src="${blobUrl("cid1")}" alt=""></p>`);
    expect(images).toEqual([blob("cid1")]);
    expect(counts).toEqual({ missingImage: 1 });
  });

  it("reads text held as inline children, with hard breaks", () => {
    const { html } = convert(
      pckt(block("text", { content: [text("Line one"), block("hardBreak"), text("Line two")] })),
    );
    expect(html).toBe("<p>Line one<br>Line two</p>");
  });

  it("keeps a list's start, its nested lists and an item's extra paragraphs", () => {
    const { html } = convert(
      pckt(
        block("orderedList", {
          attrs: { start: 3 },
          content: [
            block("listItem", {
              content: [text("Three"), block("bulletList", { content: [{ content: [text("Inside")] }] }), text("More")],
            }),
          ],
        }),
      ),
    );
    expect(html).toBe('<ol start="3"><li>Three<br>More<ul><li>Inside</li></ul></li></ol>');
  });

  it("lists blocks it can't convert, keeping any text", () => {
    const { html, counts } = convert(pckt(text("Hi"), block("gallery"), block("noteEmbed", { plaintext: "A note" })));
    expect(html).toBe("<p>Hi</p><p>A note</p>");
    expect(counts).toEqual({ unsupportedBlock: 2 });
  });

  it("makes an Embed of a Bluesky post, or a link to its page without a usable URI", () => {
    const uri = "at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3mxovjfvv4s2f";
    const { html, counts } = convert(
      pckt(
        block("blueskyEmbed", { postRef: { uri } }),
        block("blueskyEmbed", { attrs: { url: "https://bsky.app/profile/a.test/post/3abc" } }),
      ),
    );
    expect(html).toBe(
      `<figure data-embed="bluesky" data-embed-ref="${uri}"><a href="https://bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur/post/3mxovjfvv4s2f"><strong>Bluesky post</strong></a></figure>` +
        '<p><a href="https://bsky.app/profile/a.test/post/3abc">https://bsky.app/profile/a.test/post/3abc</a></p>',
    );
    expect(counts).toEqual({ missingPost: 1 });
  });
});
