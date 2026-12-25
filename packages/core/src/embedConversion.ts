import { hasEmbedPlayer } from "./embeds.js";
import {
  EMBED_KIND_LABEL,
  embedHtml,
  guessEmbedKind,
  webUrl,
  type EmbedData,
} from "./embedData.js";

// Another app's media becomes an Embed wherever it can (skyscribe-app ADR
// 0078, SDK ADR 0007). It arrives as a player address (an iframe's src, an
// embed URL) or a page address; either becomes the matching Embed when
// renderEmbeds can play it, and a link card when it can't. Shared by the
// Block Content converters and by skyscribe.app's Import (iframes in HTML
// and Markdown bodies), so both make the same Embeds. Pure.

/** A player address turned back into the page it plays, where the
 * provider's pattern allows: the stored link is the page a person would
 * visit. */
function pageUrlOf(raw: string): { url: string; ref?: string } {
  const url = new URL(raw);
  const host = url.hostname.replace(/^www\./, "");
  let match: RegExpMatchArray | null;
  if (
    (host === "youtube.com" || host === "youtube-nocookie.com") &&
    (match = url.pathname.match(/^\/embed\/([A-Za-z0-9_-]{11})/))
  ) {
    const start = url.searchParams.get("start");
    return {
      url: `https://www.youtube.com/watch?v=${match[1]}${start ? `&t=${start}` : ""}`,
    };
  }
  if (
    host === "player.vimeo.com" &&
    (match = url.pathname.match(/^\/video\/(\d+)/))
  ) {
    const hash = url.searchParams.get("h");
    return { url: `https://vimeo.com/${match[1]}${hash ? `/${hash}` : ""}` };
  }
  if (
    host === "open.spotify.com" &&
    (match = url.pathname.match(/^\/embed\/(\w+)\/([A-Za-z0-9]{22})/))
  ) {
    return { url: `https://open.spotify.com/${match[1]}/${match[2]}` };
  }
  if (host === "w.soundcloud.com") {
    const page = webUrl(url.searchParams.get("url"));
    if (page) return { url: page };
  }
  if (
    host === "codepen.io" &&
    (match = url.pathname.match(/^\/([\w-]+)\/embed\/(?:preview\/)?(\w+)/))
  ) {
    return { url: `https://codepen.io/${match[1]}/pen/${match[2]}` };
  }
  if (
    host === "bandcamp.com" &&
    (match = url.pathname.match(
      /^\/EmbeddedPlayer\/(?:v=2\/)?(album|track)=(\d+)/,
    ))
  ) {
    return { url: url.href, ref: `${match[1]}=${match[2]}` };
  }
  return { url: url.href };
}

/** An Embed for media from another app: its kind when renderEmbeds can play
 * it (`playable`), otherwise a link card to the page. Null when the
 * address isn't a web address at all. */
export function mediaEmbed(
  raw: string,
  details: { title?: string; description?: string; image?: string } = {},
): { embed: EmbedData; playable: boolean } | null {
  if (!webUrl(raw)) return null;
  const { url, ref } = pageUrlOf(raw);
  const kind = guessEmbedKind(url);
  const extra = {
    ...(details.description?.trim()
      ? { description: details.description.trim() }
      : {}),
    ...(webUrl(details.image) ? { image: details.image } : {}),
  };
  if (kind !== "link" && kind !== "bluesky") {
    const embed: EmbedData = {
      kind,
      url,
      ...(ref ? { ref } : {}),
      title: details.title?.trim() || EMBED_KIND_LABEL[kind],
      ...extra,
    };
    if (hasEmbedPlayer(embedHtml(embed))) {
      return { embed, playable: true };
    }
  }
  return {
    embed: {
      kind: "link",
      url,
      title:
        details.title?.trim() || new URL(url).hostname.replace(/^www\./, ""),
      ...extra,
    },
    playable: false,
  };
}

/** A link card for a page another app showed as a card (Leaflet and pckt
 * `website`, Offprint `webBookmark`), from the details it already
 * carries: no fetch. */
export function linkCardEmbed(
  raw: string,
  details: { title?: string; description?: string; image?: string } = {},
): EmbedData | null {
  const url = webUrl(raw);
  if (!url) return null;
  return {
    kind: "link",
    url,
    title: details.title?.trim() || new URL(url).hostname.replace(/^www\./, ""),
    ...(details.description?.trim()
      ? { description: details.description.trim() }
      : {}),
    ...(webUrl(details.image) ? { image: details.image } : {}),
  };
}

/** Bluesky post URIs (`at://did/app.bsky.feed.post/rkey`) anywhere in a
 * Document's content, for fetching their snapshots before converting. */
export function blueskyPostUris(content: unknown): string[] {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== "object") return;
    for (const v of Object.values(value)) {
      if (
        typeof v === "string" &&
        /^at:\/\/did:[^/]+\/app\.bsky\.feed\.post\/[a-z2-7]{13}$/.test(v)
      ) {
        found.add(v);
      } else {
        walk(v);
      }
    }
  };
  walk(content);
  return Array.from(found);
}
