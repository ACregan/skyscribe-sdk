import type { StandardDocument, StandardPublication } from "@skyscribe-sdk/core";
import { buildCanonicalUrl, buildPublicationUrl } from "@skyscribe-sdk/core";

// An SVG Image on the SkyScribe CDN (skyscribe-app ADR 0119) is stored as
// <did>/<uuid>/image.svg, with its Raster Copies beside it. Social networks
// don't accept SVG in a share card, so ogImage and twitterImage use the
// 1200px Raster Copy instead. Any other address is used as it is. Same rule
// as @skyscribe-sdk/core's generateDocumentMeta and skyscribe-site. Not
// exported: Nuxt auto-imports every export in this folder.
const SVG_IMAGE = /^(https:\/\/cdn\.skyscribe\.app\/[^?#]+\/)image\.svg$/;

function shareCardImageUrl(imageUrl: string | null | undefined): string | undefined {
  if (!imageUrl) return undefined;
  const svg = SVG_IMAGE.exec(imageUrl);
  return svg ? `${svg[1]}1200.webp` : imageUrl;
}

export function documentSeoMeta(document: StandardDocument, publication: StandardPublication) {
  const canonicalUrl = buildCanonicalUrl(document, publication);
  // SEO Settings (core ADR 0004) replace the title and description here.
  const title = document.seo?.title ?? document.title;
  const description = document.seo?.description ?? document.description ?? undefined;
  return {
    title: `${title} — ${publication.name}`,
    ogType: "article" as const,
    ogTitle: title,
    ogDescription: description,
    ogUrl: canonicalUrl,
    ogSiteName: publication.name,
    ogImage: shareCardImageUrl(document.coverImageUrl),
    twitterCard: (document.coverImageUrl
      ? "summary_large_image"
      : "summary") as "summary_large_image" | "summary",
    twitterTitle: title,
    twitterDescription: description,
    twitterImage: shareCardImageUrl(document.coverImageUrl),
    ...(document.seo?.noindex ? { robots: "noindex" } : {}),
  };
}

export function publicationSeoMeta(publication: StandardPublication) {
  const url = buildPublicationUrl(publication);
  return {
    title: publication.name,
    ogType: "website" as const,
    ogTitle: publication.name,
    ogDescription: publication.description ?? undefined,
    ogUrl: url,
    ogSiteName: publication.name,
    ogImage: shareCardImageUrl(publication.splashImageUrl),
    twitterCard: (publication.splashImageUrl
      ? "summary_large_image"
      : "summary") as "summary_large_image" | "summary",
    twitterTitle: publication.name,
    twitterDescription: publication.description ?? undefined,
    twitterImage: shareCardImageUrl(publication.splashImageUrl),
  };
}

/** @deprecated Use `documentSeoMeta`. */
export const articleSeoMeta = documentSeoMeta;
/** @deprecated Use `publicationSeoMeta`. */
export const siteSeoMeta = publicationSeoMeta;
