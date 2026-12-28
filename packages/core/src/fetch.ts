import type { StandardPublication, StandardDocument, DocumentRef, ArticleResult } from "./types.js";
import { openRepo, type PdsRecord, type Repo } from "./pdsRecords.js";
import { isScribePublication, toDocument, toPublication, type RawDocument, type RawPublication } from "./record.js";
import { resolveIdentifier, _clearCaches as _clearResolveCaches } from "./resolve.js";
import { slugFromUri, didFromUri } from "./utils.js";
import { NotFoundError, PdsFetchError, PdsUnreachableError } from "./errors.js";
import { TtlCache } from "./ttlCache.js";

const PUBLICATION_URI_CACHE_TTL_MS = 60_000;

// At most 1,000 Publications (ADR 0006).
const publicationUriCache = new TtlCache<string>(PUBLICATION_URI_CACHE_TTL_MS, 1000);

export function _clearAllCaches(): void {
  publicationUriCache.clear();
  _clearResolveCaches();
}

function normalizeUrl(url: unknown): string {
  return typeof url === "string" ? url.replace(/\/+$/, "") : "";
}

function cacheKeyOf(repo: Repo, publicationUrl: string): string {
  return `${repo.did}:${normalizeUrl(publicationUrl)}`;
}

// The author's Publication at this URL. Another site.standard app may have
// written a record for the same URL: the one with the Scribe extension wins,
// because it's the one fetchPublication can read.
async function lookupPublication(repo: Repo, publicationUrl: string): Promise<PdsRecord<RawPublication>> {
  const wanted = normalizeUrl(publicationUrl);
  let other: PdsRecord<RawPublication> | undefined;
  for await (const record of repo.list<RawPublication>("site.standard.publication")) {
    if (normalizeUrl(record.value.url) !== wanted) continue;
    if (isScribePublication(record.value)) return record;
    other ??= record;
  }
  if (other) return other;
  throw new NotFoundError(`Publication not found: ${publicationUrl}`);
}

/** Works for any app's Publication: its AT URI is all this needs. */
export async function resolvePublicationUri(
  author: string,
  publicationUrl: string,
  signal?: AbortSignal
): Promise<string> {
  const did = await resolveIdentifier(author, signal);
  const cached = publicationUriCache.get(`${did}:${normalizeUrl(publicationUrl)}`);
  if (cached) return cached;

  const repo = await openRepo(did, signal);
  const { uri } = await lookupPublication(repo, publicationUrl);
  publicationUriCache.set(cacheKeyOf(repo, publicationUrl), uri);
  return uri;
}

// The record at the cached URI, or undefined when there's none to use: then
// the caller looks the Publication up afresh (it may have been deleted and
// created again under another rkey).
async function readCachedPublication(
  repo: Repo,
  publicationUrl: string
): Promise<PdsRecord<RawPublication> | undefined> {
  const cacheKey = cacheKeyOf(repo, publicationUrl);
  const uri = publicationUriCache.get(cacheKey);
  if (!uri) return undefined;
  try {
    return await repo.get<RawPublication>("site.standard.publication", slugFromUri(uri));
  } catch (error) {
    const answered = error instanceof NotFoundError || error instanceof PdsFetchError;
    if (!answered || error instanceof PdsUnreachableError) throw error;
    publicationUriCache.delete(cacheKey);
    return undefined;
  }
}

export async function fetchPublication(
  author: string,
  publicationUrl: string,
  signal?: AbortSignal
): Promise<StandardPublication> {
  const repo = await openRepo(author, signal);
  let record = await readCachedPublication(repo, publicationUrl);
  if (!record || !isScribePublication(record.value)) {
    record = await lookupPublication(repo, publicationUrl);
    publicationUriCache.set(cacheKeyOf(repo, publicationUrl), record.uri);
  }
  if (!isScribePublication(record.value)) {
    throw new NotFoundError(`Publication not found: ${publicationUrl} (${record.uri} wasn't written by SkyScribe)`);
  }
  return toPublication(record.uri, record.value);
}

// Fetches by record key (rkey). Current Documents have opaque TID rkeys,
// so a human-readable slug only matches very old records: use
// fetchDocumentBySlug for slugs.
export async function fetchDocument(
  author: string,
  rkey: string,
  signal?: AbortSignal
): Promise<StandardDocument> {
  const repo = await openRepo(author, signal);
  const { uri, value } = await repo.get<RawDocument>("site.standard.document", rkey);
  return toDocument(uri, value);
}

/**
 * The Document a URL slug names in a Publication (ADR 0006): its slug, or
 * failing that its rkey. With `category`, only that Category is searched.
 * A Document in the Publication owner's own repo wins over a
 * Collaborator's, so a Collaborator can't take over the owner's URL by
 * reusing a slug; otherwise the first listed wins. undefined when none.
 */
export function findDocumentRef(
  publication: StandardPublication,
  documentSlug: string,
  category?: string
): DocumentRef | undefined {
  const refs = publication.categories
    .filter((c) => category === undefined || c.slug === category)
    .flatMap((c) => c.documents);
  const owner = ownerOf(publication.uri);
  const bySlug = refs.filter((r) => r.slug === documentSlug);
  const candidates = bySlug.length > 0 ? bySlug : refs.filter((r) => slugFromUri(r.uri) === documentSlug);
  return candidates.find((r) => ownerOf(r.uri) === owner) ?? candidates[0];
}

function ownerOf(uri: string): string | null {
  try {
    return didFromUri(uri);
  } catch {
    return null;
  }
}

export interface FetchDocumentBySlugOptions {
  signal?: AbortSignal;
  /** Search only this Category (its slug), as a URL with the Category in
   * it should. */
  category?: string;
}

export async function fetchDocumentBySlug(
  author: string,
  publicationUrl: string,
  documentSlug: string,
  options?: AbortSignal | FetchDocumentBySlugOptions
): Promise<StandardDocument> {
  const { signal, category } = isAbortSignal(options) ? { signal: options, category: undefined } : (options ?? {});
  const publication = await fetchPublication(author, publicationUrl, signal);

  const ref = findDocumentRef(publication, documentSlug, category);
  if (!ref) throw new NotFoundError(`Document not found: ${documentSlug}`);

  // ref.uri names the Document's own repo: usually the Publication owner's,
  // but a Collaborator's when their Document is listed. Resolve from that
  // URI's own DID, not the Publication's `author`.
  return fetchDocument(didFromUri(ref.uri), slugFromUri(ref.uri), signal);
}

function isAbortSignal(value: unknown): value is AbortSignal {
  return typeof value === "object" && value !== null && "aborted" in value && "addEventListener" in value;
}

// ── Deprecated names (ADR 0005): removed in the next major ──────────────

/** @deprecated Use `fetchPublication`. */
export const fetchSite = fetchPublication;
/** @deprecated Use `fetchDocument`. */
export const fetchArticle = fetchDocument;
/** @deprecated Use `fetchDocumentBySlug`, which returns the
 * `StandardDocument` itself (it carries its own `uri`). */
export async function fetchArticleBySlug(
  author: string,
  publicationUrl: string,
  articleSlug: string,
  signal?: AbortSignal
): Promise<ArticleResult> {
  const article = await fetchDocumentBySlug(author, publicationUrl, articleSlug, signal);
  return { article, uri: article.uri };
}
