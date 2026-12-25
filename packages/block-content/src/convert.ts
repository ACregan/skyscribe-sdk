import { createBlockContext, type BlockContentChange, type BlockContext, type ContextOptions } from "./context.js";
import { blocks, isBlock, readBlob, type BlobRef, type Block } from "./blocks.js";
import { convertLeaflet } from "./leaflet.js";
import { convertOffprint } from "./offprint.js";
import { convertPckt } from "./pckt.js";

export type BlockContentOptions = ContextOptions;

export type BlockContentResult =
  | {
      ok: true;
      html: string;
      /** The image blobs the HTML shows, once each. */
      images: BlobRef[];
      /** What was simplified or left out, and how many times. */
      changes: BlockContentChange[];
    }
  | {
      ok: false;
      /** - `unsupported`: not a format this package converts.
       * - `not-loaded`: the body is in a separate file on the author's
       *   PDS, which hasn't been loaded yet.
       * - `empty`: there's no body, or nothing in it to show. */
      reason: "unsupported" | "not-loaded" | "empty";
    };

interface Format {
  /** Where the blocks are, and where a separate file of them is named. */
  body: string;
  file: string;
  convert(content: Block, ctx: BlockContext): string;
}

// By content.$type.
const FORMATS = new Map<unknown, Format>([
  ["pub.leaflet.content", { body: "pages", file: "blobPages", convert: convertLeaflet }],
  ["blog.pckt.content", { body: "items", file: "blob", convert: convertPckt }],
  ["app.offprint.content", { body: "items", file: "blob", convert: convertOffprint }],
]);

/**
 * Turns a Block Content body (a Document's `rawContent`) into HTML. Makes
 * no requests, and never throws because of what the body holds.
 *
 * Text and addresses are escaped, and only `http` and `https` links are
 * kept. That isn't a sanitiser: for other accounts' Documents, still
 * sanitise last, after `renderEmbeds` (ADR 0006).
 */
export function blockContentToHtml(body: unknown, options: BlockContentOptions): BlockContentResult {
  if (body === undefined || body === null) return { ok: false, reason: "empty" };
  const format = isBlock(body) ? FORMATS.get(body.$type) : undefined;
  if (!isBlock(body) || !format) return { ok: false, reason: "unsupported" };
  if (blocks(body[format.body]).length === 0) {
    return { ok: false, reason: readBlob(body[format.file]) ? "not-loaded" : "empty" };
  }

  const { ctx, finish } = createBlockContext(options);
  const result = finish(format.convert(body, ctx));
  return hasContent(result.html) ? { ok: true, ...result } : { ok: false, reason: "empty" };
}

// Any text, or an element that shows something without any. The converters
// only write <img>; the others can come from an author's raw HTML.
function hasContent(html: string): boolean {
  return (
    /<(?:img|video|audio|iframe|embed|object|svg)\b/i.test(html) || html.replace(/<[^<>]*>/g, "").trim() !== ""
  );
}
