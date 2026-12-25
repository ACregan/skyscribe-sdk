import { EMBED_KIND_LABEL, embedHtml, hasEmbedPlayer, mediaEmbed, type EmbedData } from "@skyscribe-sdk/core";
import { inlineOf, linkParagraph, pdsBlobUrl, type Author, type BlobRef, type Block } from "./blocks.js";
import { MAX_HTML_SIZE, MAX_NESTING } from "./limits.js";
import { renderRichText } from "./richText.js";

// What every format's converter shares (ADR 0007). All three keep text as
// plaintext plus byte-range facets, and images as blobs on the author's
// PDS. Each converter walks its own block tree and writes HTML through
// this context, which counts the changes, numbers the footnotes and
// collects the images.

/** What can be simplified or left out:
 * - `noPlayer`: media with no player, shown as a link card
 * - `missingImage`: an image with no file or address, left out
 * - `gallery`: shown as separate images
 * - `footnote`: moved to a numbered Notes list at the end
 * - `math`: shown as its LaTeX source
 * - `callout`: shown as a quote
 * - `button`: shown as a link
 * - `page`: a linked page, added at the end
 * - `canvas`: a free-form page, laid out as one column
 * - `missingPost`: a Bluesky post that couldn't be found, shown as a link
 * - `rawHtml`: the author's own HTML, left out (see the `rawHtml` option)
 * - `nesting`: lists, quotes or tables nested too deep, flattened
 * - `formatting`: more formatting in one block than the limit, or a link
 *   that's too long: the text is kept without it
 * - `unsupportedBlock`: any other block: its text if it has any */
export type BlockContentChangeKind =
  | "noPlayer"
  | "missingImage"
  | "gallery"
  | "footnote"
  | "math"
  | "callout"
  | "button"
  | "page"
  | "canvas"
  | "missingPost"
  | "rawHtml"
  | "nesting"
  | "formatting"
  | "unsupportedBlock";

export interface BlockContentChange {
  kind: BlockContentChangeKind;
  count: number;
}

export interface ContextOptions extends Author {
  /** Where to load an image from instead of the author's PDS, such as your
   * own resizer. Return a full `https` address: link cards leave out an
   * image without one. */
  imageUrl?: (blob: BlobRef) => string;
  /** Bluesky posts you've already fetched, by `at://` URI, so their text
   * and author are in the HTML. `null` marks one that's gone: it becomes a
   * plain link. A post that isn't here still becomes an Embed. */
  posts?: ReadonlyMap<string, EmbedData | null>;
  /** Keep HTML the author typed (Leaflet's HTML block) exactly as it is.
   * Only if you sanitise the result. */
  rawHtml?: boolean;
}

/** How one format writes its blocks. */
export interface BlockWriter {
  /** For a block that holds others (a list, a quote, a table), those
   * blocks in reading order. Null for any other. */
  parts(block: Block): Block[] | null;
  /** A block that holds others. Writes them through `ctx.block`. */
  container(block: Block, ctx: BlockContext): string;
  /** Any other block. */
  leaf(block: Block, ctx: BlockContext): string;
}

/** Thrown out of a conversion that writes more than MAX_HTML_SIZE. */
export class TooMuchHtml extends Error {}

export interface BlockContext {
  /** A block's HTML. Containers go one level deeper; past the nesting
   * limit, what they hold is written flat, one piece after another. */
  block(writer: BlockWriter, block: Block): string;
  change(kind: BlockContentChangeKind): void;
  /** Where to load this image from. Also records it as used. */
  image(blob: BlobRef): string;
  /** Rich text as inline HTML; footnotes become numbered markers. */
  text(plaintext: unknown, facets: unknown): string;
  /** An Embed's stored HTML. */
  embed(data: EmbedData): string;
  /** Media (a player or page address): the matching Embed when it can be
   * played, otherwise a link card. */
  media(url: unknown, details?: { title?: string; description?: string; image?: string }): string;
  /** A Bluesky post, by its at:// URI: an Embed, or a link to `url` when
   * the post is gone or its URI isn't one Bluesky's player takes. */
  bluesky(uri: unknown, url: string | null): string;
  /** HTML the author typed, if the caller allows it. */
  rawHtml(html: string): string;
}

export function createBlockContext(options: ContextOptions): {
  ctx: BlockContext;
  finish(bodyHtml: string): { html: string; images: BlobRef[]; changes: BlockContentChange[] };
} {
  const counts = new Map<BlockContentChangeKind, number>();
  const images = new Map<string, BlobRef>();
  const notes: string[] = [];
  let depth = 0;
  let written = 0;

  const count = (html: string) => {
    written += html.length;
    if (written > MAX_HTML_SIZE) throw new TooMuchHtml();
    return html;
  };
  const leaf = (writer: BlockWriter, block: Block) => count(writer.leaf(block, ctx));

  // Without recursing: there's no limit on how deep this part goes.
  const flat = (writer: BlockWriter, parts: Block[]) => {
    const pieces: string[] = [];
    const waiting = parts.reverse();
    while (waiting.length > 0) {
      const block = waiting.pop()!;
      const inner = writer.parts(block);
      if (inner) {
        for (const part of inner.reverse()) waiting.push(part);
      } else {
        const html = inlineOf(leaf(writer, block));
        if (html) pieces.push(html);
      }
    }
    return pieces.length ? `<p>${pieces.join("<br>")}</p>` : "";
  };

  const ctx: BlockContext = {
    block(writer, block) {
      const parts = writer.parts(block);
      if (!parts) return leaf(writer, block);
      if (depth === MAX_NESTING && parts.length > 0) {
        ctx.change("nesting");
        return flat(writer, [...parts]);
      }
      depth++;
      const html = writer.container(block, ctx);
      depth--;
      return html;
    },
    change: (kind) => counts.set(kind, (counts.get(kind) ?? 0) + 1),
    image(blob) {
      images.set(blob.ref.$link, blob);
      return options.imageUrl ? options.imageUrl(blob) : pdsBlobUrl(options, blob);
    },
    text(plaintext, facets) {
      const dropped = () => ctx.change("formatting");
      return renderRichText(typeof plaintext === "string" ? plaintext : "", facets, {
        footnote(note) {
          notes.push(count(renderRichText(note.text, note.facets, { footnote: () => null, dropped })));
          ctx.change("footnote");
          return notes.length;
        },
        dropped,
      });
    },
    embed: embedHtml,
    media(url, details) {
      const result = typeof url === "string" ? mediaEmbed(url, details) : null;
      if (!result) return "";
      if (!result.playable) ctx.change("noPlayer");
      return embedHtml(result.embed);
    },
    bluesky(uri, url) {
      const post = typeof uri === "string" ? options.posts?.get(uri) : null;
      if (post) return embedHtml(post);
      if (post === undefined && url) {
        const html = embedHtml({ kind: "bluesky", url, ref: uri as string, title: EMBED_KIND_LABEL.bluesky });
        if (hasEmbedPlayer(html)) return html;
      }
      ctx.change("missingPost");
      return url ? linkParagraph(url) : "";
    },
    rawHtml(html) {
      if (options.rawHtml) return html;
      if (html.trim()) ctx.change("rawHtml");
      return "";
    },
  };

  return {
    ctx,
    finish(bodyHtml) {
      // The markers stay as superscript numbers, and the notes become a
      // numbered list at the end.
      const notesHtml = notes.length
        ? `<hr><p><strong>Notes</strong></p><ol>${notes.map((note) => `<li>${note}</li>`).join("")}</ol>`
        : "";
      return {
        html: bodyHtml + notesHtml,
        images: Array.from(images.values()),
        changes: Array.from(counts, ([kind, count]) => ({ kind, count })),
      };
    },
  };
}
