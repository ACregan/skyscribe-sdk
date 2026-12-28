import type { StandardDocument, StandardPublication } from "./types.js";
import { httpsUrlOrUndefined } from "./utils.js";

export function buildCanonicalUrl(
  document: Pick<StandardDocument, "canonicalUrl" | "path">,
  publication: StandardPublication
): string {
  const stored = httpsUrlOrUndefined(document.canonicalUrl);
  if (stored) return stored;
  const base = `https://${publication.domain.replace(/\/$/, "")}`;
  const path = document.path.startsWith("/") ? document.path : `/${document.path}`;
  // Publishing writes `path` with the base path already in it
  // ("/blog/essays/my-post"), so only add the base path when it's missing.
  // Prepending it unconditionally produced "/blog/blog/essays/my-post".
  const prefix = publication.basePath ? `/${publication.basePath}` : "";
  const hasPrefix = prefix !== "" && (path === prefix || path.startsWith(`${prefix}/`));
  return `${base}${hasPrefix ? "" : prefix}${path}`;
}

export function buildPublicationUrl(publication: StandardPublication): string {
  return `https://${publication.domain}${publication.basePath ? `/${publication.basePath}` : ""}`;
}
