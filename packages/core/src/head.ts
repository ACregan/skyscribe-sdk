import { buildCanonicalUrl, buildPublicationUrl } from "./urls.js";
import type { StandardDocument, StandardPublication } from "./types.js";

/** What a page's `<head>` says, decided once and in plain values. Each
 * framework's helper only puts them under its own names. */
export interface PageHead {
  type: "article" | "website";
  /** For `<title>`: a Document's ends in the Publication's name. */
  title: string;
  /** For `og:title` and `twitter:title`: without the Publication's name. */
  shareTitle: string;
  /** For the meta, Open Graph and Twitter descriptions. */
  description?: string;
  /** For the canonical link and `og:url`. */
  url: string;
  /** For `og:site_name`. */
  siteName: string;
  /** For `og:image` and `twitter:image`. */
  image?: string;
  twitterCard: "summary" | "summary_large_image";
  /** Ask search engines to leave the page out. */
  noindex: boolean;
}

// An SVG Image on the SkyScribe CDN (skyscribe-app ADR 0119) is stored as
// <did>/<uuid>/image.svg, with its Raster Copies beside it. Social networks
// don't accept SVG in a share card, so the 1200px Raster Copy is shared
// instead. Any other address is used as it is. Same rule as
// skyscribe-site's share cards (its app/lib/siteMeta.ts).
const SVG_IMAGE = /^(https:\/\/cdn\.skyscribe\.app\/[^?#]+\/)image\.svg$/;

function shareImage(imageUrl: string | undefined): Pick<PageHead, "image" | "twitterCard"> {
  if (!imageUrl) return { twitterCard: "summary" };
  const svg = SVG_IMAGE.exec(imageUrl);
  return { image: svg ? `${svg[1]}1200.webp` : imageUrl, twitterCard: "summary_large_image" };
}

/** The head of a Document's page. Its SEO Settings (ADR 0004) replace its
 * title and description. */
export function documentHead(
  document: Pick<StandardDocument, "title" | "description" | "coverImageUrl" | "seo" | "canonicalUrl" | "path">,
  publication: StandardPublication
): PageHead {
  const shareTitle = document.seo?.title ?? document.title;
  return {
    type: "article",
    title: `${shareTitle} — ${publication.name}`,
    shareTitle,
    description: (document.seo?.description ?? document.description) || undefined,
    url: buildCanonicalUrl(document, publication),
    siteName: publication.name,
    ...shareImage(document.coverImageUrl),
    noindex: document.seo?.noindex === true,
  };
}

/** The head of a Publication's home page. */
export function publicationHead(publication: StandardPublication): PageHead {
  return {
    type: "website",
    title: publication.name,
    shareTitle: publication.name,
    description: publication.description || undefined,
    url: buildPublicationUrl(publication),
    siteName: publication.name,
    ...shareImage(publication.splashImageUrl),
    noindex: false,
  };
}
