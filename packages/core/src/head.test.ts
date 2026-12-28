import { describe, expect, it } from "vitest";
import { documentHead, publicationHead } from "./head.js";
import type { StandardPublication } from "./types.js";

const publication: StandardPublication = {
  uri: "at://did:plc:abc/site.standard.publication/p",
  name: "NoRobots",
  domain: "norobots.blog",
  basePath: "blog",
  categories: [],
};
const document = { title: "Own title", description: "Own description", path: "/blog/tech/own-title" };

describe("documentHead", () => {
  it("falls back to the Document's own title and description", () => {
    expect(documentHead(document, publication)).toEqual({
      type: "article",
      title: "Own title — NoRobots",
      shareTitle: "Own title",
      description: "Own description",
      url: "https://norobots.blog/blog/tech/own-title",
      siteName: "NoRobots",
      twitterCard: "summary",
      noindex: false,
    });
  });

  it("lets SEO Settings replace each on its own (ADR 0004)", () => {
    expect(documentHead({ ...document, seo: { title: "SEO" } }, publication)).toMatchObject({
      title: "SEO — NoRobots",
      shareTitle: "SEO",
      description: "Own description",
      noindex: false,
    });
    expect(documentHead({ ...document, seo: { description: "SEO", noindex: true } }, publication)).toMatchObject({
      shareTitle: "Own title",
      description: "SEO",
      noindex: true,
    });
  });

  it("has no description rather than an empty one", () => {
    expect(documentHead({ ...document, description: "" }, publication).description).toBeUndefined();
  });

  it("shares an SVG Image as its 1200px Raster Copy", () => {
    const base = "https://cdn.skyscribe.app/did:plc:abc/uuid/";
    expect(documentHead({ ...document, coverImageUrl: `${base}image.svg` }, publication)).toMatchObject({
      image: `${base}1200.webp`,
      twitterCard: "summary_large_image",
    });
  });
});

describe("publicationHead", () => {
  it("uses the Publication's name, description, splash image and URL", () => {
    expect(
      publicationHead({ ...publication, description: "About", splashImageUrl: "https://norobots.blog/s.webp" })
    ).toEqual({
      type: "website",
      title: "NoRobots",
      shareTitle: "NoRobots",
      description: "About",
      url: "https://norobots.blog/blog",
      siteName: "NoRobots",
      image: "https://norobots.blog/s.webp",
      twitterCard: "summary_large_image",
      noindex: false,
    });
  });
});
