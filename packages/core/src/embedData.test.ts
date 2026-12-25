// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { embedHtml, guessEmbedKind, readEmbed, type EmbedData } from "./embedData.js";
import { EMBED_KINDS, renderEmbeds } from "./embeds.js";

const figure = (html: string) => {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  return holder.firstElementChild!;
};

describe("guessEmbedKind", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"],
    ["https://youtu.be/dQw4w9WgXcQ", "youtube"],
    ["https://vimeo.com/76979871", "vimeo"],
    ["https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT", "spotify"],
    ["https://artist.bandcamp.com/album/name", "bandcamp"],
    ["https://codepen.io/someone/pen/abc", "codepen"],
    ["https://soundcloud.com/artist/track", "soundcloud"],
    ["https://bsky.app/profile/alice.test/post/3mxovjfvv4s2f", "bluesky"],
    ["https://bsky.app/profile/alice.test", "link"],
    ["https://example.com/post", "link"],
    ["not a url", "link"],
  ])("%s is %s", (url, kind) => {
    expect(guessEmbedKind(url)).toBe(kind);
  });
});

describe("embedHtml and readEmbed", () => {
  it("writes the stored shape, escaped", () => {
    expect(
      embedHtml({
        kind: "link",
        url: "https://example.com/?a=1&b=2",
        title: 'A "quoted" <title>',
        description: "Desc",
        image: "https://example.com/og.jpg",
      }),
    ).toBe(
      '<figure data-embed="link"><a href="https://example.com/?a=1&amp;b=2"><img src="https://example.com/og.jpg" alt=""><strong>A &quot;quoted&quot; &lt;title&gt;</strong><span>Desc</span></a></figure>',
    );
  });

  it("leaves out an image that isn't a web address", () => {
    expect(
      embedHtml({
        kind: "link",
        url: "https://example.com/",
        title: "T",
        image: "javascript:alert(1)",
      }),
    ).not.toContain("<img");
  });

  it("reads back what it writes", () => {
    const data = {
      kind: "bluesky" as const,
      url: "https://bsky.app/profile/a.test/post/3mxovjfvv4s2f",
      ref: "at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3mxovjfvv4s2f",
      title: "Alice (@a.test)",
      description: "Hello",
      image: "https://cdn.test/avatar.jpg",
      date: "2026-10-12T16:05:43.207Z",
    };
    expect(readEmbed(figure(embedHtml(data)))).toEqual(data);
  });

  it("refuses an unknown kind or a link that isn't a web address", () => {
    expect(
      readEmbed(
        figure(
          '<figure data-embed="iframe"><a href="https://x.test/">x</a></figure>',
        ),
      ),
    ).toBeNull();
    expect(
      readEmbed(
        figure(
          '<figure data-embed="youtube"><a href="javascript:alert(1)">x</a></figure>',
        ),
      ),
    ).toBeNull();
  });
});

describe("embedHtml, for any caller", () => {
  // The app's dates, exactly: UTC, ordinal day, short month.
  it.each([
    ["2026-10-12T16:05:43.207Z", "12th Oct 2026"],
    ["2026-01-13T23:30:00Z", "13th Jan 2026"],
    ["2026-11-01", "1st Nov 2026"],
    ["2026-11-02T00:30:00+02:00", "1st Nov 2026"],
    ["2026-11-22T00:00:00Z", "22nd Nov 2026"],
    ["2026-12-03T00:00:00Z", "3rd Dec 2026"],
    ["last <week>", "last &lt;week&gt;"],
  ])("writes a post's date %s as %s", (date, text) => {
    const html = embedHtml({ kind: "bluesky", url: "https://bsky.app/", title: "T", date });
    expect(html).toContain(`>${text}</time>`);
  });

  it("uses the address as the title when there isn't one", () => {
    expect(embedHtml({ kind: "link", url: "https://example.com/", title: " " })).toBe(
      '<figure data-embed="link"><a href="https://example.com/"><strong>https://example.com/</strong></a></figure>',
    );
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "/relative", ""])(
    "writes nothing for the address %j, which isn't a web address",
    (url) => {
      expect(embedHtml({ kind: "youtube", url, title: "T" })).toBe("");
    },
  );

  it("escapes every part", () => {
    const hostile = '"><script>alert(1)</script>';
    const html = embedHtml({
      kind: "link",
      url: `https://example.com/${hostile}`,
      ref: hostile,
      title: hostile,
      description: hostile,
      image: `https://example.com/${hostile}`,
      date: hostile,
    });
    const element = figure(html);
    expect(html).not.toContain("<script");
    expect(element.parentElement!.children).toHaveLength(1);
    expect(element.querySelector("strong")!.textContent).toBe(hostile);
  });
});

describe("renderEmbeds reads what embedHtml writes", () => {
  const PLAYED: Record<Exclude<EmbedData["kind"], "link">, [url: string, ref: string | undefined, src: string]> = {
    youtube: [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30",
      undefined,
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=30",
    ],
    vimeo: ["https://vimeo.com/76979871/abc123", undefined, "https://player.vimeo.com/video/76979871?dnt=1&h=abc123"],
    spotify: [
      "https://open.spotify.com/album/4cOdK2wGLETKBW3PvgPWqT",
      undefined,
      "https://open.spotify.com/embed/album/4cOdK2wGLETKBW3PvgPWqT",
    ],
    bandcamp: [
      "https://artist.bandcamp.com/album/name",
      "album=1234567",
      "https://bandcamp.com/EmbeddedPlayer/album=1234567/",
    ],
    codepen: ["https://codepen.io/someone/pen/abcDEF1", undefined, "https://codepen.io/someone/embed/abcDEF1"],
    soundcloud: ["https://soundcloud.com/artist/track", undefined, "https://w.soundcloud.com/player/?"],
    bluesky: [
      "https://bsky.app/profile/a.test/post/3mxovjfvv4s2f",
      "at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3mxovjfvv4s2f",
      "https://embed.bsky.app/embed/did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3mxovjfvv4s2f",
    ],
  };

  it.each(EMBED_KINDS.filter((kind) => kind !== "link"))("plays %s", (kind) => {
    const [url, ref, src] = PLAYED[kind];
    const rendered = figure(renderEmbeds(embedHtml({ kind, url, ref, title: 'A "B" & C' }), { clickToLoad: false }));
    const iframe = rendered.querySelector("iframe");
    expect(iframe?.getAttribute("src")?.startsWith(src)).toBe(true);
    expect(iframe?.getAttribute("title")).toBe('A "B" & C');
  });

  it("shows a link card as a card", () => {
    expect(renderEmbeds(embedHtml({ kind: "link", url: "https://example.com/", title: "T" }))).toBe(
      '<figure class="scribe-embed scribe-embed-link" data-embed="link"><a href="https://example.com/"><strong>T</strong></a></figure>',
    );
  });
});
