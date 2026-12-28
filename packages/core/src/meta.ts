import type { StandardDocument, StandardPublication } from "./types.js";
import { documentHead, publicationHead, type PageHead } from "./head.js";
import { buildCanonicalUrl, buildPublicationUrl } from "./urls.js";

export { buildCanonicalUrl, buildPublicationUrl };

// A plain, JSON-serializable object — matches the shape consuming frameworks'
// own JSON-LD types expect (e.g. React Router's LdJsonObject) without this
// package depending on any framework's types directly.
export type JsonLdObject = {
  [key: string]: string | number | boolean | null | JsonLdObject | JsonLdObject[];
};

export type ScribeMetaTag =
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string }
  | { tagName: "link"; rel: string; href: string }
  | { "script:ld+json": JsonLdObject };

/** A `<link>` tag, as the meta helpers describe one. */
export type StandardSiteLink = { tagName: "link"; rel: string; href: string };

/** The `<link rel="site.standard.publication">` tag (and, given a Document,
 * `<link rel="site.standard.document">`) that tell other apps which records
 * a page shows. Bluesky needs them, server-rendered, to draw its
 * Standard.site link card. The meta helpers include them already; use this
 * on pages that don't use the meta helpers (Category pages, custom heads). */
export function standardSiteLinks(
  publication: StandardPublication,
  document?: StandardDocument
): StandardSiteLink[] {
  const links: StandardSiteLink[] = [
    { tagName: "link", rel: "site.standard.publication", href: publication.uri },
  ];
  if (document) {
    links.push({ tagName: "link", rel: "site.standard.document", href: document.uri });
  }
  return links;
}

// Standalone so frameworks whose metadata API has no room for a raw
// <script> tag (e.g. Next.js's Metadata object) can still get the
// structured-data payload and render it themselves.
export function generateDocumentJsonLd(
  document: StandardDocument,
  publication: StandardPublication
): JsonLdObject {
  const canonicalUrl = buildCanonicalUrl(document, publication);
  const authorName = document.contributors?.[0]?.displayName ?? publication.name;

  const jsonLd: JsonLdObject = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: document.title,
    datePublished: document.publishedAt,
    dateModified: document.updatedAt,
    mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl },
    author: { "@type": "Person", name: authorName },
    publisher: {
      "@type": "Organization",
      name: publication.name,
      ...(publication.logoImageUrl
        ? { logo: { "@type": "ImageObject", url: publication.logoImageUrl } }
        : {}),
    },
  };
  if (document.description) jsonLd.description = document.description;
  if (document.coverImageUrl) jsonLd.image = document.coverImageUrl;
  if (document.tags?.length) jsonLd.keywords = document.tags.join(", ");
  return jsonLd;
}

/**
 * JSON-LD as text for a `<script type="application/ld+json">`. Use it
 * instead of `JSON.stringify`, which leaves `</script>` in a Document's
 * title able to close the tag and run script on your page (ADR 0006).
 * `<`, `>`, `&`, U+2028 and U+2029 are written as `\u` escapes, which
 * JSON parsers read back unchanged.
 */
export function serializeJsonLd(value: unknown): string {
  return (JSON.stringify(value) ?? "null")
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function generatePublicationJsonLd(publication: StandardPublication): JsonLdObject {
  const jsonLd: JsonLdObject = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: publication.name,
    url: buildPublicationUrl(publication),
  };
  if (publication.description) jsonLd.description = publication.description;
  return jsonLd;
}

export function generateDocumentMeta(
  document: StandardDocument,
  publication: StandardPublication
): ScribeMetaTag[] {
  // The JSON-LD headline keeps the Document's own title: SEO Settings
  // (ADR 0004) change the head only.
  return headTags(
    documentHead(document, publication),
    standardSiteLinks(publication, document),
    generateDocumentJsonLd(document, publication)
  );
}

export function generatePublicationMeta(publication: StandardPublication): ScribeMetaTag[] {
  return headTags(
    publicationHead(publication),
    standardSiteLinks(publication),
    generatePublicationJsonLd(publication)
  );
}

function headTags(head: PageHead, links: StandardSiteLink[], jsonLd: JsonLdObject): ScribeMetaTag[] {
  const tags: ScribeMetaTag[] = [
    { title: head.title },
    { tagName: "link", rel: "canonical", href: head.url },
    ...links,
    { property: "og:type", content: head.type },
    { property: "og:title", content: head.shareTitle },
    { property: "og:url", content: head.url },
    { property: "og:site_name", content: head.siteName },
    { name: "twitter:title", content: head.shareTitle },
    { name: "twitter:card", content: head.twitterCard },
  ];
  if (head.description) {
    tags.push({ name: "description", content: head.description });
    tags.push({ property: "og:description", content: head.description });
    tags.push({ name: "twitter:description", content: head.description });
  }
  if (head.noindex) tags.push({ name: "robots", content: "noindex" });
  if (head.image) {
    tags.push({ property: "og:image", content: head.image });
    tags.push({ name: "twitter:image", content: head.image });
  }
  tags.push({ "script:ld+json": jsonLd });
  return tags;
}

// ── Deprecated names (ADR 0005): removed in the next major ──────────────

/** @deprecated Use `buildPublicationUrl`. */
export const buildSiteUrl = buildPublicationUrl;
/** @deprecated Use `generateDocumentJsonLd`. */
export const generateArticleJsonLd = generateDocumentJsonLd;
/** @deprecated Use `generatePublicationJsonLd`. */
export const generateSiteJsonLd = generatePublicationJsonLd;
/** @deprecated Use `generateDocumentMeta`. */
export const generateArticleMeta = generateDocumentMeta;
/** @deprecated Use `generatePublicationMeta`. */
export const generateSiteMeta = generatePublicationMeta;
