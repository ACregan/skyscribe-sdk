import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError, PdsFetchError } from "./errors.js";
import { _clearAllCaches, fetchDocument, fetchDocumentBySlug, fetchPublication, resolvePublicationUri } from "./fetch.js";
import { listPublications } from "./list.js";
import { withRetry } from "./retry.js";
import { fakePds } from "./testing/fakePds.js";

const DID = "did:plc:author";
const URL_ = "https://example.com";
const scribe = { domain: "example.com", basePath: "blog", title: "Mine", groups: [] as object[] };
const mine = { url: URL_, name: "Mine", scribe };
const document = { title: "Hello", path: "/blog/essays/hello", site: "", publishedAt: "", updatedAt: "" };

function serve(publications: Array<{ rkey: string; value: unknown }>, documents: Array<{ rkey: string; value: unknown }> = []) {
  const pds = fakePds({
    [DID]: {
      handle: "alice.example",
      records: { "site.standard.publication": publications, "site.standard.document": documents },
    },
  });
  vi.stubGlobal("fetch", pds.fetch);
  return pds;
}

beforeEach(() => _clearAllCaches());
afterEach(() => vi.unstubAllGlobals());

describe("a record that isn't there", () => {
  it("is a NotFoundError, which withRetry doesn't retry", async () => {
    const pds = serve([]);
    await expect(withRetry(() => fetchDocument("alice.example", "gone"), { delaysMs: [1] })).rejects.toBeInstanceOf(NotFoundError);
    expect(pds.requests.filter((r) => r.includes("getRecord"))).toHaveLength(1);
  });

  it("is a NotFoundError for a Document that's still listed in the Publication", async () => {
    const article = { uri: `at://${DID}/site.standard.document/gone`, slug: "hello", title: "Hello", createdAt: "" };
    serve([{ rkey: "p", value: { ...mine, scribe: { ...scribe, groups: [{ slug: "essays", title: "Essays", articles: [article] }] } } }]);
    await expect(fetchDocumentBySlug(DID, URL_, "hello")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("isn't how a failing PDS reads", async () => {
    const pds = serve([], [{ rkey: "d", value: document }]);
    pds.failWith(500);
    const failed = fetchDocument(DID, "d");
    await expect(failed).rejects.toBeInstanceOf(PdsFetchError);
    pds.failWith(null);
    expect((await fetchDocument(DID, "d")).title).toBe("Hello");
  });

  // Bluesky gives the same answer when a handle's DNS is briefly down, and
  // most sites name their author by handle: a 404 would drop their pages.
  it("isn't how an unresolvable handle reads: that stays retryable", async () => {
    serve([]);
    await expect(fetchDocument("nobody.example", "d")).rejects.toBeInstanceOf(PdsFetchError);
  });
});

describe("finding a Publication by its URL", () => {
  it("looks past the first 100", async () => {
    const others = Array.from({ length: 120 }, (_, i) => ({ rkey: `o${i}`, value: { ...mine, url: `https://o${i}.example` } }));
    serve([...others, { rkey: "mine", value: mine }]);
    expect((await fetchPublication(DID, URL_)).uri).toBe(`at://${DID}/site.standard.publication/mine`);
  });

  it("stops at the page that has it", async () => {
    const others = Array.from({ length: 120 }, (_, i) => ({ rkey: `o${i}`, value: { ...mine, url: `https://o${i}.example` } }));
    const pds = serve([{ rkey: "mine", value: mine }, ...others]);
    await fetchPublication(DID, URL_);
    expect(pds.requests.filter((r) => r.includes("listRecords"))).toHaveLength(1);
  });
});

describe("another app's Publication (no Scribe extension)", () => {
  const theirs = { rkey: "theirs", value: { url: URL_, name: "Theirs" } };

  it("is a NotFoundError from fetchPublication, not a TypeError", async () => {
    serve([theirs]);
    await expect(fetchPublication(DID, URL_)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("still has an AT URI to resolve, before and after fetchPublication refuses it", async () => {
    serve([theirs]);
    expect(await resolvePublicationUri(DID, URL_)).toBe(`at://${DID}/site.standard.publication/theirs`);
    await expect(fetchPublication(DID, URL_)).rejects.toBeInstanceOf(NotFoundError);
    expect(await resolvePublicationUri(DID, URL_)).toBe(`at://${DID}/site.standard.publication/theirs`);
  });

  it("doesn't hide SkyScribe's record for the same URL", async () => {
    serve([theirs, { rkey: "mine", value: mine }]);
    expect((await fetchPublication(DID, URL_)).name).toBe("Mine");
    expect(await resolvePublicationUri(DID, URL_)).toBe(`at://${DID}/site.standard.publication/mine`);
    expect(await listPublications(DID)).toHaveLength(1);
  });

  it("with an unreadable url is skipped", async () => {
    serve([{ rkey: "odd", value: { url: 7 } }, { rkey: "mine", value: mine }]);
    expect((await fetchPublication(DID, URL_)).name).toBe("Mine");
  });
});
