import { escapeHtml, isBlock, webUrl, type Block } from "./blocks.js";
import { MAX_FORMATTING, MAX_LINK_LENGTH } from "./limits.js";

// Plaintext plus facets → inline HTML, for Leaflet, pckt and Offprint
// alike: all three use Bluesky-style facets, a byte range of the UTF-8
// text with a list of features. Features are matched on the part of their
// $type after "#", so "pub.leaflet.richtext.facet#bold",
// "blog.pckt.richtext.facet#bold" and "app.bsky.richtext.facet#bold" are
// all bold. Unknown features leave their text as it is.

interface Facet {
  index?: { byteStart?: unknown; byteEnd?: unknown };
  features?: unknown;
}

export interface Footnote {
  text: string;
  facets: unknown;
}

// Outermost first. Code sits innermost so its text stays monospace.
const FORMATS: Array<[string, string]> = [
  ["bold", "strong"],
  ["italic", "em"],
  ["underline", "u"],
  ["strikethrough", "s"],
  ["highlight", "mark"],
  ["code", "code"],
];
const INNERMOST_FIRST = [...FORMATS].reverse();

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function featureKind(feature: Block): string {
  const type = typeof feature.$type === "string" ? feature.$type : "";
  return type.slice(type.indexOf("#") + 1);
}

/** Where a link-like feature points: links, and mentions of a Bluesky
 * account (by DID or handle) or of a web page. */
function hrefOf(feature: Block): string | null {
  const kind = featureKind(feature);
  const field = (name: string) =>
    typeof feature[name] === "string" ? (feature[name] as string) : "";
  let url = "";
  if (kind === "link" || kind === "webMention") url = field("uri");
  else if (kind === "didMention")
    url = `https://bsky.app/profile/${field("did")}`;
  else if (kind === "mention") {
    const who = field("handle") || field("did");
    url = who ? `https://bsky.app/profile/${who}` : "";
  } else if (kind === "atMention") url = field("href");
  return webUrl(url);
}

function featuresOf(facet: Facet): Block[] {
  return Array.isArray(facet.features) ? facet.features.filter(isBlock) : [];
}

function footnoteOf(facet: Facet): Footnote | null {
  const feature = featuresOf(facet).find((f) => featureKind(f) === "footnote");
  if (!feature) return null;
  return {
    text:
      typeof feature.contentPlaintext === "string"
        ? feature.contentPlaintext
        : "",
    facets: feature.contentFacets,
  };
}

function rangeOf(facet: Facet, length: number): [number, number] | null {
  const start = facet.index?.byteStart;
  const end = facet.index?.byteEnd;
  if (typeof start !== "number" || typeof end !== "number") return null;
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  const a = Math.max(0, Math.min(start, length));
  const b = Math.max(a, Math.min(end, length));
  return [a, b];
}

export interface RichTextCallbacks {
  /** Called once per footnote, in order. Returns the marker number to
   * show; null leaves the footnote out (one inside another). */
  footnote(note: Footnote): number | null;
  /** Called once if some formatting was left out: more than
   * MAX_FORMATTING, or a link over MAX_LINK_LENGTH. */
  dropped(): void;
}

interface Span<T> {
  start: number;
  end: number;
  value: T;
}

// The text is cut wherever a facet starts or ends, and each piece gets the
// formatting that covers it. Every step takes time in line with the text
// and its formatting (sorting aside), however the facets overlap.
export function renderRichText(plaintext: string, facets: unknown, callbacks: RichTextCallbacks): string {
  const bytes = encoder.encode(plaintext);
  const notes: Span<Footnote>[] = [];
  const features: Span<Block>[] = [];
  const cuts = new Set([0, bytes.length]);
  let left = MAX_FORMATTING;
  let dropped = false;

  for (const facet of Array.isArray(facets) ? (facets.filter(isBlock) as Facet[]) : []) {
    const range = rangeOf(facet, bytes.length);
    if (!range) continue;
    const [start, end] = range;
    const note = footnoteOf(facet);
    const all = featuresOf(facet);
    // A range with no features still cuts the text, so it counts as one.
    const kept = all.slice(0, left);
    if (note) notes.push({ start, end, value: note });
    else if (left === 0 || kept.length < all.length) dropped = true;
    if (!note && left === 0) continue;
    cuts.add(start).add(end);
    if (note) continue;
    left -= Math.max(1, kept.length);
    if (start < end) for (const value of kept) features.push({ start, end, value });
  }

  const points = Array.from(cuts).sort((a, b) => a - b);
  const indexOf = new Map(points.map((point, i) => [point, i]));
  const pieceCount = points.length - 1;

  const links: Span<string>[] = [];
  // How many of each format start (or, negative, end) at each point.
  const changes = new Map(FORMATS.map(([kind]) => [kind, new Map<number, number>()]));
  for (const { start, end, value } of features) {
    const format = changes.get(featureKind(value));
    if (format) {
      format.set(start, (format.get(start) ?? 0) + 1);
      format.set(end, (format.get(end) ?? 0) - 1);
    }
    const href = hrefOf(value);
    if (href === null) continue;
    if (href.length > MAX_LINK_LENGTH) dropped = true;
    else links.push({ start, end, value: href });
  }
  if (dropped) callbacks.dropped();

  // Footnotes, by where their marker goes. A footnote over some text (Leaflet
  // marks one with a "*") replaces that text; an empty one sits at its point.
  notes.sort((x, y) => x.start - y.start);
  const notesAt = new Map<number, Footnote[]>();
  for (const { start, end, value } of notes) {
    if (start !== end) continue;
    const here = notesAt.get(start);
    if (here) here.push(value);
    else notesAt.set(start, [value]);
  }
  const noteOver = firstOver(notes, indexOf, pieceCount);
  const linkOver = firstOver(links, indexOf, pieceCount);

  // Neighbouring pieces with the same link share one <a>.
  let out = "";
  let run = "";
  let runHref: string | null = null;
  const flush = () => {
    out += runHref ? `<a href="${escapeHtml(runHref)}">${run}</a>` : run;
    run = "";
  };
  const emit = (html: string, href: string | null) => {
    if (href !== runHref) flush();
    runHref = href;
    run += html;
  };
  const emitMarker = (note: Footnote) => {
    const n = callbacks.footnote(note);
    emit(n === null ? "" : `<sup>${n}</sup>`, null);
  };

  const active = new Map(FORMATS.map(([kind]) => [kind, 0]));
  for (let i = 0; i <= pieceCount; i++) {
    const point = points[i];
    notesAt.get(point)?.forEach(emitMarker);
    if (i === pieceCount) break;
    for (const [kind, format] of changes) {
      active.set(kind, active.get(kind)! + (format.get(point) ?? 0));
    }
    const note = noteOver[i];
    if (note) {
      if (note.start === point) emitMarker(note.value);
      continue;
    }
    let html = escapeHtml(decoder.decode(bytes.subarray(point, points[i + 1]))).replace(/\n/g, "<br>");
    for (const [kind, tag] of INNERMOST_FIRST) {
      if (active.get(kind)! > 0) html = `<${tag}>${html}</${tag}>`;
    }
    emit(html, linkOver[i]?.value ?? null);
  }
  flush();
  return out;
}

/** For each piece of the text, the first of `spans` that covers it. Each
 * piece is claimed once and then skipped over, so many long spans cost no
 * more than short ones. */
function firstOver<T>(spans: Span<T>[], indexOf: Map<number, number>, pieceCount: number): Array<Span<T> | undefined> {
  const over = new Array<Span<T> | undefined>(pieceCount);
  if (spans.length === 0) return over;
  // The next unclaimed piece at or after each one, shortened as it's used.
  const next = Array.from({ length: pieceCount + 1 }, (_, i) => i);
  const unclaimed = (i: number) => {
    while (next[i] !== i) i = next[i] = next[next[i]];
    return i;
  };
  for (const span of spans) {
    const end = indexOf.get(span.end)!;
    for (let i = unclaimed(indexOf.get(span.start)!); i < end; i = unclaimed(i)) {
      over[i] = span;
      next[i] = i + 1;
    }
  }
  return over;
}
