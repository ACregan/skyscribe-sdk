import type { PageHead, StandardDocument, StandardPublication } from "@skyscribe-sdk/core";
import { documentHead, publicationHead } from "@skyscribe-sdk/core";

// Not exported: Nuxt auto-imports every export in this folder.
function toSeoMeta(head: PageHead) {
  return {
    title: head.title,
    description: head.description,
    ogTitle: head.shareTitle,
    ogDescription: head.description,
    ogUrl: head.url,
    ogSiteName: head.siteName,
    ogImage: head.image,
    twitterCard: head.twitterCard,
    twitterTitle: head.shareTitle,
    twitterDescription: head.description,
    twitterImage: head.image,
  };
}

export function documentSeoMeta(document: StandardDocument, publication: StandardPublication) {
  const head = documentHead(document, publication);
  return { ...toSeoMeta(head), ogType: "article" as const, ...(head.noindex ? { robots: "noindex" } : {}) };
}

export function publicationSeoMeta(publication: StandardPublication) {
  return { ...toSeoMeta(publicationHead(publication)), ogType: "website" as const };
}

/** @deprecated Use `documentSeoMeta`. */
export const articleSeoMeta = documentSeoMeta;
/** @deprecated Use `publicationSeoMeta`. */
export const siteSeoMeta = publicationSeoMeta;
