import { describe, it, expect } from "vitest";
import { renderEmbeds } from "@skyscribe-sdk/core";
import { blockContentToHtml, type BlockContentOptions } from "./index.js";
import leafletRecord from "./__fixtures__/leaflet.json";

// The fixture is a real record, written in Leaflet as a test post. The
// smaller cases come from block shapes found in real records.

const AUTHOR = { did: "did:plc:author", pds: "https://pds.test" };
const blobUrl = (cid: string) =>
  `https://pds.test/xrpc/com.atproto.sync.getBlob?did=did%3Aplc%3Aauthor&amp;cid=${cid}`;

const leaflet = (...blocks: unknown[]) => ({
  $type: "pub.leaflet.content",
  pages: [{ $type: "pub.leaflet.pages.linearDocument", blocks: blocks.map((block) => ({ block })) }],
});
const block = (kind: string, fields: object = {}) => ({ $type: `pub.leaflet.blocks.${kind}`, ...fields });
const text = (plaintext: string) => block("text", { plaintext });
const blob = (cid: string) => ({ $type: "blob", ref: { $link: cid }, mimeType: "image/png", size: 100 });

function convert(body: unknown, options: Partial<BlockContentOptions> = {}) {
  const result = blockContentToHtml(body, { ...AUTHOR, ...options });
  if (!result.ok) throw new Error(`Not converted: ${result.reason}`);
  return { ...result, counts: Object.fromEntries(result.changes.map((c) => [c.kind, c.count])) };
}

describe("a Leaflet article", () => {
  it("converts the test post", () => {
    const { html, counts, images } = convert(leafletRecord.content);
    expect(counts).toEqual({ math: 1 });
    expect(html).toContain("It has <strong>bold</strong>, <em>italic</em>, <s>struck</s> and plain text.");
    expect(html).toContain("<h2>A header block</h2>");
    expect(html).toContain('<p>This sentence links to <a href="https://skyscribe.app/">SkyScribe</a></p>');
    expect(html).toContain("<ol><li>Step one</li><li>Step two</li></ol>");
    expect(html).toContain("<blockquote><p>A block quote, written in Leaflet.</p></blockquote>");
    expect(html).toContain("<hr>");
    expect(html).toContain('<pre data-language="latex">E = mc^2</pre>');
    expect(html).toContain('alt="A blue banner reading SkyScribe import test image"');
    // The link card's image is a blob too, handled like body images.
    expect(html).toContain(
      `<figure data-embed="link"><a href="https://skyscribe.app/"><img src="${blobUrl("bafkreiag7v6wk2p4ynyxs7dbwflc3zxkgezltb4se3gyuhr6ei4ho7rl5q")}" alt=""><strong>SkyScribe</strong>`,
    );
    expect(html).toContain(
      '<figure data-embed="youtube"><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"><strong>YouTube video</strong></a></figure>',
    );
    expect(images.map((image) => image.ref.$link)).toEqual([
      "bafkreiag7v6wk2p4ynyxs7dbwflc3zxkgezltb4se3gyuhr6ei4ho7rl5q",
      "bafkreidjytwgvsb6qzytq5n2gu66noa2dlbssqx2xf27lmjgw7isuttp5a",
    ]);
  });

  it("keeps nested lists and checklists", () => {
    const { html } = convert(
      leaflet(
        block("unorderedList", {
          children: [
            { content: text("Parent"), children: [{ content: text("Child") }] },
            { content: text("Done"), checked: true },
          ],
        }),
      ),
    );
    expect(html).toBe(
      '<ul><li>Parent<ul><li>Child</li></ul></li><li role="checkbox" aria-checked="true">Done</li></ul>',
    );
  });

  it("keeps a code block's language and an ordered list's start", () => {
    const { html } = convert(
      leaflet(
        block("code", { plaintext: "x <= 1", language: "typescript" }),
        block("orderedList", { startIndex: 4, children: [{ content: text("Four") }] }),
      ),
    );
    expect(html).toBe('<pre data-language="typescript">x &lt;= 1</pre><ol start="4"><li>Four</li></ol>');
  });

  it("adds linked pages at the end and lays out a canvas top to bottom", () => {
    const { html, counts } = convert({
      $type: "pub.leaflet.content",
      pages: [
        { $type: "pub.leaflet.pages.linearDocument", blocks: [{ block: text("Main") }, { block: block("page", { id: "p2" }) }] },
        {
          $type: "pub.leaflet.pages.canvas",
          id: "p2",
          blocks: [
            { x: 0, y: 200, block: text("Low") },
            { x: 0, y: 10, block: text("High") },
          ],
        },
      ],
    });
    expect(html).toBe("<p>Main</p><hr><p>High</p><p>Low</p>");
    expect(counts).toEqual({ page: 1, canvas: 1 });
  });

  it("keeps the text of blocks it can't convert, and lists them", () => {
    const { html, counts } = convert(
      leaflet(block("poll", { pollRef: {} }), {
        $type: "page.cavu.blocks.screenplay",
        element: "dialogue",
        plaintext: "We need a bigger boat.",
      }),
    );
    expect(html).toBe("<p>We need a bigger boat.</p>");
    expect(counts).toEqual({ unsupportedBlock: 2 });
  });

  it("shows media with no player as a link card, and a button as a link", () => {
    const { html, counts } = convert(
      leaflet(
        block("iframe", { url: "https://maps.example.com/embed" }),
        block("button", { url: "https://shop.test/", text: "Buy" }),
      ),
    );
    expect(html).toBe(
      '<figure data-embed="link"><a href="https://maps.example.com/embed"><strong>maps.example.com</strong></a></figure>' +
        '<p><a href="https://shop.test/">Buy</a></p>',
    );
    expect(counts).toEqual({ embed: 1, button: 1 });
  });
});

describe("images", () => {
  const gallery = block("imageGallery", {
    images: [
      { image: blob("cid1"), alt: "One" },
      { image: blob("cid2"), alt: "Two" },
      { image: blob("cid1"), alt: "One again" },
    ],
  });

  it("load from the author's PDS, and are listed once each", () => {
    const { html, images, counts } = convert(leaflet(gallery));
    expect(html).toBe(
      `<p><img src="${blobUrl("cid1")}" alt="One"></p>` +
        `<p><img src="${blobUrl("cid2")}" alt="Two"></p>` +
        `<p><img src="${blobUrl("cid1")}" alt="One again"></p>`,
    );
    expect(images).toEqual([blob("cid1"), blob("cid2")]);
    expect(counts).toEqual({ gallery: 1 });
  });

  it("load from imageUrl's address when it's given", () => {
    const { html } = convert(leaflet(block("image", { image: blob("cid1"), alt: 'A "b"', caption: "C & D" })), {
      imageUrl: ({ ref, mimeType }) => `https://cdn.test/${ref.$link}?type=${mimeType}&w=800`,
    });
    expect(html).toBe(
      '<p><img src="https://cdn.test/cid1?type=image/png&amp;w=800" alt="A &quot;b&quot;"></p><p><em>C &amp; D</em></p>',
    );
  });

  it("are left out and listed when the blob is missing", () => {
    const { html, counts, images } = convert(leaflet(text("Hi"), block("image", { alt: "Gone" })));
    expect(html).toBe("<p>Hi</p>");
    expect(counts).toEqual({ image: 1 });
    expect(images).toEqual([]);
  });
});

describe("Bluesky posts", () => {
  const uri = "at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3mxovjfvv4s2f";
  const page = "https://bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur/post/3mxovjfvv4s2f";
  const body = leaflet(block("bskyPost", { postRef: { uri, cid: "c" } }));

  it("become an Embed from their at:// URI alone, which renderEmbeds plays", () => {
    const { html, changes } = convert(body);
    expect(html).toBe(
      `<figure data-embed="bluesky" data-embed-ref="${uri}"><a href="${page}"><strong>Bluesky post</strong></a></figure>`,
    );
    expect(changes).toEqual([]);
    expect(renderEmbeds(html)).toContain(
      'src="https://embed.bsky.app/embed/did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3mxovjfvv4s2f',
    );
  });

  it("carry the text and author passed in posts", () => {
    const post = {
      kind: "bluesky" as const,
      url: "https://bsky.app/profile/bsky.app/post/3mxovjfvv4s2f",
      ref: uri,
      title: "Bluesky (@bsky.app)",
      description: "Hello",
    };
    const { html, changes } = convert(body, { posts: new Map([[uri, post]]) });
    expect(html).toBe(
      `<figure data-embed="bluesky" data-embed-ref="${uri}"><a href="https://bsky.app/profile/bsky.app/post/3mxovjfvv4s2f"><strong>Bluesky (@bsky.app)</strong><span>Hello</span></a></figure>`,
    );
    expect(changes).toEqual([]);
  });

  it("are a plain link, and listed, when posts says they're missing", () => {
    const { html, counts } = convert(body, { posts: new Map([[uri, null]]) });
    expect(html).toBe(`<p><a href="${page}">${page}</a></p>`);
    expect(counts).toEqual({ postGone: 1 });
  });

  it("are a plain link when the URI isn't one Bluesky's player takes", () => {
    const { html, counts } = convert(
      leaflet(block("bskyPost", { postRef: { uri: "at://did:plc:x/app.bsky.feed.post/3abc" } })),
    );
    expect(html).toBe(
      '<p><a href="https://bsky.app/profile/did:plc:x/post/3abc">https://bsky.app/profile/did:plc:x/post/3abc</a></p>',
    );
    expect(counts).toEqual({ postGone: 1 });
  });
});

describe("raw HTML", () => {
  const raw = '<video><source src="https://v.test/a.mp4"></video>';

  it("is dropped and listed", () => {
    const { html, counts } = convert(leaflet(text("Hi"), block("html", { html: raw })));
    expect(html).toBe("<p>Hi</p>");
    expect(counts).toEqual({ rawHtml: 1 });
  });

  it("is kept as it is with rawHtml, even with nothing else in the article", () => {
    const { html, changes } = convert(leaflet(block("html", { html: raw })), { rawHtml: true });
    expect(html).toBe(raw);
    expect(changes).toEqual([]);
  });
});
