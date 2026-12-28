import type { Metadata } from "next";
import type { StandardDocument, StandardPublication } from "@skyscribe-sdk/core";
import {
  documentHead,
  generateDocumentJsonLd,
  generatePublicationJsonLd,
  publicationHead,
  serializeJsonLd,
  standardSiteLinks,
} from "@skyscribe-sdk/core";
import type { PageHead } from "@skyscribe-sdk/core";

// Re-exported so consumers can render structured data and the
// site.standard link tags themselves. Next's Metadata object has no field
// for a raw <script> or an arbitrary <link rel>, so the page renders
// <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
// (never JSON.stringify: a Document's title could close the script tag),
// and standardSiteLinks()'s tags as <link> elements (React 19 hoists them
// into the head).
export { generateDocumentJsonLd, generatePublicationJsonLd, serializeJsonLd, standardSiteLinks };

export function documentMetadata(
  document: StandardDocument,
  publication: StandardPublication
): Metadata {
  return toMetadata(documentHead(document, publication));
}

export function publicationMetadata(publication: StandardPublication): Metadata {
  return toMetadata(publicationHead(publication));
}

function toMetadata(head: PageHead): Metadata {
  const shared = {
    title: head.shareTitle,
    description: head.description,
    ...(head.image ? { images: [head.image] } : {}),
  };
  return {
    title: head.title,
    description: head.description,
    alternates: { canonical: head.url },
    ...(head.noindex ? { robots: { index: false } } : {}),
    openGraph: { type: head.type, url: head.url, siteName: head.siteName, ...shared },
    twitter: { card: head.twitterCard, ...shared },
  };
}

// ── Deprecated names (ADR 0005): removed in the next major ──────────────

/** @deprecated Use `documentMetadata`. */
export const articleMetadata = documentMetadata;
/** @deprecated Use `publicationMetadata`. */
export const siteMetadata = publicationMetadata;
