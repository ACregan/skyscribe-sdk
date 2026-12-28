// Internal: the one way core reads records from an author's PDS, and the
// one place that decides what a failed read means. Callers say which
// collection they want; they never build a request or look at a status.
//
//   - the record isn't there -> NotFoundError (retrying can't help)
//   - any other error status -> PdsFetchError
//   - no answer at all       -> PdsUnreachableError (from pdsFetch)
import { NotFoundError, PdsFetchError } from "./errors.js";
import { pdsFetch } from "./http.js";
import { resolveIdentifier, resolvePds } from "./resolve.js";

type Collection = "site.standard.publication" | "site.standard.document";

export interface PdsRecord<T> {
  uri: string;
  value: T;
}

export interface Repo {
  did: string;
  /** One record. Throws NotFoundError when it doesn't exist. */
  get<T>(collection: Collection, rkey: string): Promise<PdsRecord<T>>;
  /** Every record in a collection, in the PDS's order. The next page is
   * only fetched when it's reached, so stop early to save requests. */
  list<T>(collection: Collection): AsyncGenerator<PdsRecord<T>>;
}

/** The most pages of 100 a listing reads before giving up (ADR 0006). */
export const MAX_LIST_PAGES = 50;

/** An author's repo, by handle or DID, on whichever PDS holds it. */
export async function openRepo(author: string, signal?: AbortSignal): Promise<Repo> {
  const did = await resolveIdentifier(author, signal);
  const pdsUrl = await resolvePds(did, signal);

  const request = (method: "getRecord" | "listRecords", params: Record<string, string>) => {
    const url = new URL(`${pdsUrl}/xrpc/com.atproto.repo.${method}`);
    url.searchParams.set("repo", did);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    return pdsFetch(url, { signal });
  };

  return {
    did,

    async get<T>(collection: Collection, rkey: string) {
      const uri = `at://${did}/${collection}/${rkey}`;
      const res = await request("getRecord", { collection, rkey });
      if (!res.ok) {
        if (await isMissing(res)) throw new NotFoundError(`Record not found: ${uri}`);
        throw new PdsFetchError(`Failed to fetch ${uri}: ${res.statusText}`);
      }
      const { value } = (await res.json()) as { value: T };
      return { uri, value };
    },

    async *list<T>(collection: Collection) {
      const seen = new Set<string>();
      let cursor: string | undefined;
      let pages = 0;
      do {
        // A PDS could hand back cursors forever. Throw rather than return a
        // silently partial list: a sitemap or feed that quietly drops
        // Documents is worse than a clear error.
        if (++pages > MAX_LIST_PAGES) throw new PdsFetchError(`Too many pages listing ${collection} for ${did}`);
        const res = await request("listRecords", { collection, limit: "100", ...(cursor ? { cursor } : {}) });
        if (!res.ok) throw new PdsFetchError(`Failed to list ${collection}: ${res.statusText}`);
        const page = (await res.json()) as { records: PdsRecord<T>[]; cursor?: string };
        for (const { uri, value } of page.records) yield { uri, value };
        cursor = page.cursor;
        if (cursor) {
          if (seen.has(cursor)) throw new PdsFetchError(`Repeated cursor listing ${collection} for ${did}`);
          seen.add(cursor);
        }
      } while (cursor);
    },
  };
}

// Bluesky's PDS answers 400 with a RecordNotFound code, not 404. Other 400s
// (a repo it doesn't hold, say) don't mean the record is gone.
async function isMissing(res: Response): Promise<boolean> {
  if (res.status === 404) return true;
  if (res.status !== 400) return false;
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return body?.error === "RecordNotFound";
}
