import { blockContentToHtml, type BlockContentOptions } from "./index.js";

// Shared by the format tests. Not part of the package.

export const blob = (cid: string, mimeType = "image/png") => ({
  $type: "blob",
  ref: { $link: cid },
  mimeType,
  size: 100,
});

/** A blob's address on the test author's PDS, as it appears in HTML. */
export const blobUrl = (cid: string) =>
  `https://pds.test/xrpc/com.atproto.sync.getBlob?did=did%3Aplc%3Aauthor&amp;cid=${cid}`;

/** Converts a body that should convert, with its changes also as `counts`. */
export function convert(body: unknown, options: Partial<BlockContentOptions> = {}) {
  const result = blockContentToHtml(body, { did: "did:plc:author", pds: "https://pds.test", ...options });
  if (!result.ok) throw new Error(`Not converted: ${result.reason}`);
  return { ...result, counts: Object.fromEntries(result.changes.map((c) => [c.kind, c.count])) };
}

/** Every block each format has, and a body of one block. */
export const BLOCK_KINDS = {
  "pub.leaflet.content": {
    body: (block: unknown) => ({ pages: [{ blocks: [{ block }] }] }),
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
