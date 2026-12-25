// Reading blocks and writing their HTML: what the converters share.
// Everything here takes any value a record could hold.

/** An image blob on the author's PDS, as records store it. */
export interface BlobRef {
  $type: "blob";
  ref: { $link: string };
  mimeType: string;
  size: number;
}

/** Whose Document it is: where its files are. */
export interface Author {
  /** The author's DID. */
  did: string;
  /** The address of the author's PDS. */
  pds: string;
}

/** A blob's address on the author's PDS. */
export function pdsBlobUrl({ did, pds }: Author, blob: BlobRef): string {
  const url = new URL(`${pds.replace(/\/+$/, "")}/xrpc/com.atproto.sync.getBlob`);
  url.searchParams.set("did", did);
  url.searchParams.set("cid", blob.ref.$link);
  return url.href;
}

export type Block = Record<string, unknown>;

export function isBlock(value: unknown): value is Block {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function blocks(value: unknown): Block[] {
  return Array.isArray(value) ? value.filter(isBlock) : [];
}

/** The last segment of a $type: "pub.leaflet.blocks.text" → "text". */
export function kindOf(block: Block): string {
  const type = typeof block.$type === "string" ? block.$type : "";
  return type.slice(type.lastIndexOf(".") + 1);
}

export function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A web address (http or https), or null. */
export function webUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** A blob ref in any of the shapes records use (JSON `$link`, or a CID
 * object a client decoded), or null. */
export function readBlob(value: unknown): BlobRef | null {
  if (!isBlock(value)) return null;
  const ref = value.ref as { $link?: unknown; toString?: () => string } | null;
  const link =
    typeof ref?.$link === "string"
      ? ref.$link
      : ref && !Array.isArray(ref) && typeof ref.toString === "function"
        ? ref.toString()
        : null;
  const mimeType = str(value.mimeType);
  if (!link || link === "[object Object]" || !mimeType) return null;
  const size = typeof value.size === "number" ? value.size : 0;
  return { $type: "blob", ref: { $link: link }, mimeType, size };
}

export function linkParagraph(url: string, label?: string): string {
  const text = label?.trim() || url;
  return `<p><a href="${escapeHtml(url)}">${escapeHtml(text)}</a></p>`;
}

/** A Bluesky post's web address, from its at:// URI. */
export function bskyPostUrl(uri: unknown): string | null {
  const match = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/.exec(
    str(uri),
  );
  return match ? `https://bsky.app/profile/${match[1]}/post/${match[2]}` : null;
}

/** A heading of level 1 to 6, or 2 when the record doesn't say. */
export function heading(level: unknown, html: string): string {
  const n = typeof level === "number" ? Math.min(Math.max(Math.round(level), 1), 6) : 2;
  return html ? `<h${n}>${html}</h${n}>` : "";
}

export function imageHtml(src: string, alt: unknown, caption?: string): string {
  const img = `<p><img src="${escapeHtml(src)}" alt="${escapeHtml(str(alt))}"></p>`;
  return caption ? `${img}<p><em>${caption}</em></p>` : img;
}

export function codeBlock(code: string, language?: unknown): string {
  const lang = str(language).replace(/[^\w+#.-]/g, "");
  const attr = lang && lang !== "plaintext" ? ` data-language="${lang}"` : "";
  return `<pre${attr}>${escapeHtml(code)}</pre>`;
}

/** A list item: its text inline, then any nested lists. No paragraphs
 * inside, which skyscribe.app's editor can't hold. */
export function listItem(
  inline: string,
  nested: string,
  checked?: boolean,
): string {
  const attrs =
    checked === undefined
      ? ""
      : ` role="checkbox" aria-checked="${checked ? "true" : "false"}"`;
  return `<li${attrs}>${inline}${nested}</li>`;
}

/** Strips the block-level wrapper from one rendered block, for use inside
 * a list item: "<p>text</p>" → "text". */
export function inlineOf(html: string): string {
  const match = /^<(p|h[1-6])>([\s\S]*)<\/\1>$/.exec(html);
  return match ? match[2] : html;
}
