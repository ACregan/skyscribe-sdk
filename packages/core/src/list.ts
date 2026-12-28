import type { StandardPublication, DocumentRef, DocumentContributor } from "./types.js";
import { openRepo } from "./pdsRecords.js";
import { isScribePublication, toPublication, type RawPublication } from "./record.js";
import { slugFromUri } from "./utils.js";
import { readDocumentSeo } from "./seo.js";

// listRecords returns more legacy shapes than getRecord callers see.
interface RawListedDocument {
  title: string;
  path?: string;
  site: string;
  publishedAt?: string;
  description?: string | null;
  tags?: string[];
  contributors?: DocumentContributor[];
  updatedAt?: string;
  // Scribe-specific fields live in the `scribe` extension object.
  scribe?: { createdAt?: string; coverImageUrl?: string; seo?: unknown };
  // Legacy top-level fields, written by older Scribe versions.
  createdAt?: string;
  splashImageUrl?: string | null;
}

// The human-readable slug is the last segment of the document's `path`
// ("/blog/essays/my-post" → "my-post"). Records without a path (older
// drafts) fall back to the rkey.
function slugForDocument(uri: string, path: string | undefined): string {
  const fromPath = path?.split("/").filter(Boolean).at(-1);
  return fromPath ?? slugFromUri(uri);
}

export async function listPublications(
  author: string,
  signal?: AbortSignal
): Promise<StandardPublication[]> {
  const repo = await openRepo(author, signal);
  const publications: StandardPublication[] = [];
  for await (const { uri, value } of repo.list<RawPublication>("site.standard.publication")) {
    if (isScribePublication(value)) publications.push(toPublication(uri, value));
  }
  return publications;
}

export async function listDocuments(
  author: string,
  signal?: AbortSignal
): Promise<DocumentRef[]> {
  const repo = await openRepo(author, signal);
  const refs: DocumentRef[] = [];
  for await (const { uri, value } of repo.list<RawListedDocument>("site.standard.document")) {
    refs.push(toListedRef(uri, value));
  }
  return refs;
}

function toListedRef(uri: string, value: RawListedDocument): DocumentRef {
  return {
    uri,
    title: value.title,
    slug: slugForDocument(uri, value.path),
    coverImageUrl: value.scribe?.coverImageUrl ?? value.splashImageUrl ?? null,
    description: value.description,
    tags: value.tags,
    contributors: value.contributors,
    createdAt: value.scribe?.createdAt ?? value.createdAt ?? value.publishedAt ?? "",
    publishedAt: value.publishedAt,
    updatedAt: value.updatedAt,
    ...(readDocumentSeo(value.scribe?.seo)?.noindex ? { noindex: true as const } : {}),
  };
}

// ── Deprecated names (ADR 0005): removed in the next major ──────────────

/** @deprecated Use `listPublications`. */
export const listSites = listPublications;
/** @deprecated Use `listDocuments`. */
export const listArticles = listDocuments;
