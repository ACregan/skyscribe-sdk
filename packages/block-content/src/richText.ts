import { escapeHtml, isBlock, webUrl, type Block } from "./blocks.js";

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
  const a = Math.max(0, Math.min(start, length));
  const b = Math.max(a, Math.min(end, length));
  return [a, b];
}

/** `footnote` is called once per footnote, in order, and returns the
 * marker number to show; null leaves the footnote out (a footnote inside a
 * footnote). */
export function renderRichText(
  plaintext: string,
  facets: unknown,
  footnote: (note: Footnote) => number | null,
): string {
  const bytes = encoder.encode(plaintext);
  const ranged = (Array.isArray(facets) ? (facets.filter(isBlock) as Facet[]) : [])
    .map((facet) => ({ facet, range: rangeOf(facet, bytes.length) }))
    .filter(
      (f): f is { facet: Facet; range: [number, number] } => f.range !== null,
    );

  const cuts = new Set([0, bytes.length]);
  for (const { range } of ranged) range.forEach((cut) => cuts.add(cut));
  const points = Array.from(cuts).sort((a, b) => a - b);

  // Footnotes, by where their marker goes. A footnote over some text (Leaflet
  // marks one with a "*") replaces that text; an empty one sits at its point.
  const notes = ranged
    .map(({ facet, range }) => ({ note: footnoteOf(facet), range }))
    .filter((n): n is { note: Footnote; range: [number, number] } => !!n.note)
    .sort((x, y) => x.range[0] - y.range[0]);
  const marker = (note: Footnote) => {
    const n = footnote(note);
    return n === null ? "" : `<sup>${n}</sup>`;
  };

  type Piece = { html: string; href: string | null };
  const pieces: Piece[] = [];
  const emitNotesAt = (point: number) => {
    for (const n of notes) {
      if (n.range[0] === point && n.range[1] === point) {
        pieces.push({ html: marker(n.note), href: null });
      }
    }
  };

  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    emitNotesAt(a);
    const covering = notes.find(
      (n) => n.range[0] <= a && n.range[1] >= b && n.range[0] < n.range[1],
    );
    if (covering) {
      if (covering.range[0] === a)
        pieces.push({ html: marker(covering.note), href: null });
      continue;
    }
    const active = ranged
      .filter(
        ({ range }) => range[0] <= a && range[1] >= b && range[0] < range[1],
      )
      .flatMap(({ facet }) => featuresOf(facet));
    const kinds = new Set(active.map(featureKind));
    let html = escapeHtml(decoder.decode(bytes.slice(a, b))).replace(
      /\n/g,
      "<br>",
    );
    for (const [kind, tag] of [...FORMATS].reverse()) {
      if (kinds.has(kind)) html = `<${tag}>${html}</${tag}>`;
    }
    const href = active.map(hrefOf).find((url) => url !== null) ?? null;
    pieces.push({ html, href });
  }
  emitNotesAt(bytes.length);
  if (bytes.length === 0) return pieces.map((p) => p.html).join("");

  // Neighbouring pieces with the same link share one <a>.
  let out = "";
  for (let i = 0; i < pieces.length;) {
    const { href } = pieces[i];
    let run = "";
    while (i < pieces.length && pieces[i].href === href)
      run += pieces[i++].html;
    out += href ? `<a href="${escapeHtml(href)}">${run}</a>` : run;
  }
  return out;
}
