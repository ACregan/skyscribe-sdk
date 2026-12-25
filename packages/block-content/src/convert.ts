import { createBlockContext, TooMuchHtml, type BlockContentChange, type ContextOptions } from "./context.js";
import type { BlobRef } from "./blocks.js";
import { readBody } from "./formats.js";
import { isTooLarge } from "./limits.js";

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
       * - `notLoaded`: the body is in a separate file on the author's
       *   PDS. Pass it through `loadBlockContent` first.
       * - `empty`: there's no body, or nothing in it to show.
       * - `tooLarge`: far beyond any real article. */
      reason: "unsupported" | "notLoaded" | "empty" | "tooLarge";
    };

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
  const read = readBody(body);
  if (!read) return { ok: false, reason: "unsupported" };
  if (isTooLarge(body)) return { ok: false, reason: "tooLarge" };
  if (!read.complete) return { ok: false, reason: read.file ? "notLoaded" : "empty" };

  const { ctx, finish } = createBlockContext(options);
  try {
    const result = finish(read.format.convert(read.body, ctx));
    return hasContent(result.html) ? { ok: true, ...result } : { ok: false, reason: "empty" };
  } catch (error) {
    if (error instanceof TooMuchHtml) return { ok: false, reason: "tooLarge" };
    throw error;
  }
}

// Any text, or an element that shows something without any. The converters
// only write <img>; the others can come from an author's raw HTML.
function hasContent(html: string): boolean {
  return (
    /<(?:img|video|audio|iframe|embed|object|svg|input(?![^>]*\bhidden))\b/i.test(html) || html.replace(/<[^<>]*>/g, "").trim() !== ""
  );
}
