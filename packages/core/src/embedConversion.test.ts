import { describe, it, expect } from "vitest";
import { blueskyPostUris, linkCardEmbed, mediaEmbed } from "./embedConversion.js";

describe("mediaEmbed", () => {
  it.each([
    [
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=30",
      "youtube",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30",
    ],
    [
      "https://player.vimeo.com/video/76979871?h=abc123",
      "vimeo",
      "https://vimeo.com/76979871/abc123",
    ],
    [
      "https://open.spotify.com/embed/album/4cOdK2wGLETKBW3PvgPWqT?utm_source=x",
      "spotify",
      "https://open.spotify.com/album/4cOdK2wGLETKBW3PvgPWqT",
    ],
    [
      "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Ftrack&color=ff5500",
      "soundcloud",
      "https://soundcloud.com/artist/track",
    ],
    [
      "https://codepen.io/someone/embed/abcDEF1?default-tab=result",
      "codepen",
      "https://codepen.io/someone/pen/abcDEF1",
    ],
  ])("plays %s as %s, linking to the page", (src, kind, url) => {
    expect(mediaEmbed(src)).toMatchObject({
      playable: true,
      embed: { kind, url },
    });
  });

  it("reads Bandcamp's player number from its player address", () => {
    expect(
      mediaEmbed(
        "https://bandcamp.com/EmbeddedPlayer/album=1234567/size=large/",
        { title: "An album" },
      ),
    ).toMatchObject({
      playable: true,
      embed: { kind: "bandcamp", ref: "album=1234567", title: "An album" },
    });
  });

  it("makes a link card of anything it can't play", () => {
    expect(mediaEmbed("https://maps.example.com/embed?q=1")).toEqual({
      playable: false,
      embed: {
        kind: "link",
        url: "https://maps.example.com/embed?q=1",
        title: "maps.example.com",
      },
    });
    // A SoundCloud player for an API address isn't a page it can play.
    expect(
      mediaEmbed(
        "https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F123",
      )?.playable,
    ).toBe(false);
  });

  it("refuses anything that isn't a web address", () => {
    expect(mediaEmbed("javascript:alert(1)")).toBeNull();
  });
});

describe("linkCardEmbed", () => {
  it("uses the details the original stored", () => {
    expect(
      linkCardEmbed("https://example.com/", {
        title: " Example ",
        description: "D",
        image: "https://example.com/i.png",
      }),
    ).toEqual({
      kind: "link",
      url: "https://example.com/",
      title: "Example",
      description: "D",
      image: "https://example.com/i.png",
    });
  });
});

describe("blueskyPostUris", () => {
  it("finds every Bluesky post URI in a Document's content, once each", () => {
    const uri =
      "at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3mxovjfvv4s2f";
    expect(
      blueskyPostUris({
        items: [
          { post: { uri, cid: "c" } },
          { postRef: { uri } },
          {
            other:
              "at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.graph.list/3mxovjfvv4s2f",
          },
        ],
      }),
    ).toEqual([uri]);
  });

  it("finds one however deeply it's nested", () => {
    const uri = "at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3mxovjfvv4s2f";
    let content: unknown = { uri };
    for (let i = 0; i < 100_000; i++) content = [content];
    expect(blueskyPostUris(content)).toEqual([uri]);
  });
});
