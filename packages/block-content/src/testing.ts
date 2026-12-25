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
