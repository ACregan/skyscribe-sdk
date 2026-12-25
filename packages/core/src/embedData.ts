import { EMBED_KINDS, type EmbedKind } from "./embeds.js";

// An Embed as SkyScribe writes it (skyscribe-app ADR 0078): a working
// link, marked with its kind, that renderEmbeds turns into a player.
// Shared by skyscribe.app's editor and the Block Content converters (ADR
// 0007), so all of them write exactly the same HTML. Pure.
//
//   <figure data-embed="link">
//     <a href="https://example.com/post">
//       <img src="https://example.com/og.jpg" alt="">
//       <strong>Title</strong><span>Description</span>
//     </a>
//   </figure>
//
// Every kind has the same inner shape: an optional image, the title in
// <strong>, an optional description in <span>, and (Bluesky) the post's
// date in <time>. Only the link is required.

/** What an Embed holds: what embedHtml writes and readEmbed reads. */
export interface EmbedData {
  kind: EmbedKind;
  /** The page a person would visit: the source of truth for the player. */
  url: string;
  /** Where the page URL isn't enough: a Bluesky post's at:// URI, or
   * Bandcamp's "album=123" / "track=123". */
  ref?: string;
  /** The link's text: a page or video title; for a Bluesky post, its
   * author. */
  title: string;
  /** A link card's description; a Bluesky post's text (an excerpt). */
  description?: string;
  /** A link card's image, a video's thumbnail, a Bluesky author's
   * avatar. Linked where it is. */
  image?: string;
  /** A Bluesky post's date (ISO). */
  date?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A web address worth linking to, or null. */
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

/** The stored HTML for an Embed, which renderEmbeds reads. Everything in
 * it is escaped. Empty when `url` isn't an http or https address: an
 * Embed is a link first, so without one there's nothing to show. */
export function embedHtml(data: EmbedData): string {
  if (!webUrl(data.url)) return "";
  const ref = data.ref ? ` data-embed-ref="${escapeHtml(data.ref)}"` : "";
  const image = webUrl(data.image)
    ? `<img src="${escapeHtml(data.image!)}" alt="">`
    : "";
  const title = `<strong>${escapeHtml(data.title.trim() || data.url)}</strong>`;
  const description = data.description?.trim()
    ? `<span>${escapeHtml(data.description.trim())}</span>`
    : "";
  const date = data.date
    ? `<time datetime="${escapeHtml(data.date)}">${escapeHtml(formatDate(data.date))}</time>`
    : "";
  return `<figure data-embed="${escapeHtml(data.kind)}"${ref}><a href="${escapeHtml(data.url)}">${image}${title}${description}${date}</a></figure>`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2nd Nov 2026", always in UTC: skyscribe.app's one date format, copied
// so the stored HTML stays the same. Anything unreadable is left as it is.
function formatDate(iso: string): string {
  // A bare "YYYY-MM-DD" is a calendar day: read it as UTC midnight.
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${ordinal(date.getUTCDate())} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function ordinal(day: number): string {
  if (day >= 11 && day <= 13) return `${day}th`;
  return `${day}${["th", "st", "nd", "rd"][day % 10] ?? "th"}`;
}

// The parts of a DOM element readEmbed uses. Typed here rather than with
// the DOM library, which core doesn't depend on.
export interface EmbedElement {
  getAttribute(name: string): string | null;
  querySelector(selector: string): EmbedElement | null;
  textContent: string | null;
}

/** Reads an Embed back from its stored <figure>, or null if it isn't one
 * (unknown kind, no usable link). */
export function readEmbed(figure: EmbedElement): EmbedData | null {
  const kind = figure.getAttribute("data-embed");
  if (!kind || !(EMBED_KINDS as readonly string[]).includes(kind)) return null;
  const link = figure.querySelector("a[href]");
  const url = webUrl(link?.getAttribute("href"));
  if (!link || !url) return null;
  const text = (selector: string) =>
    link.querySelector(selector)?.textContent?.trim() || undefined;
  // An Embed written by hand or by an older app may be a bare link.
  const title = text("strong") ?? (link.textContent?.trim() || url);
  const ref = figure.getAttribute("data-embed-ref") ?? undefined;
  const image = webUrl(link.querySelector("img")?.getAttribute("src"));
  return {
    kind: kind as EmbedKind,
    url,
    ...(ref ? { ref } : {}),
    title,
    ...(text("span") ? { description: text("span") } : {}),
    ...(image ? { image } : {}),
    ...(link.querySelector("time")?.getAttribute("datetime")
      ? { date: link.querySelector("time")!.getAttribute("datetime")! }
      : {}),
  };
}

/** Which kind of Embed a page URL looks like, by its host. A guess:
 * hasEmbedPlayer says whether it can really be played, and mediaEmbed
 * does both. */
export function guessEmbedKind(rawUrl: string): EmbedKind {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return "link";
  }
  const host = url.hostname.replace(/^(www\.|m\.)/, "");
  if (
    host === "youtube.com" ||
    host === "youtu.be" ||
    host === "music.youtube.com" ||
    host === "youtube-nocookie.com"
  ) {
    return "youtube";
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") return "vimeo";
  if (host === "open.spotify.com") return "spotify";
  if (host === "bandcamp.com" || host.endsWith(".bandcamp.com")) {
    return "bandcamp";
  }
  if (host === "codepen.io") return "codepen";
  if (host === "soundcloud.com") return "soundcloud";
  if (
    host === "bsky.app" &&
    /^\/profile\/[^/]+\/post\/[^/]+/.test(url.pathname)
  ) {
    return "bluesky";
  }
  return "link";
}

/** What to call each kind: the title mediaEmbed gives media without one. */
export const EMBED_KIND_LABEL: Record<EmbedKind, string> = {
  link: "Link card",
  bluesky: "Bluesky post",
  youtube: "YouTube video",
  spotify: "Spotify",
  bandcamp: "Bandcamp",
  vimeo: "Vimeo video",
  codepen: "CodePen",
  soundcloud: "SoundCloud",
};
