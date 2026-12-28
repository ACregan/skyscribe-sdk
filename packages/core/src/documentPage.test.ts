import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError, PdsFetchError } from "./errors.js";
import { _clearAllCaches, fetchDocumentPage } from "./fetch.js";
import { fakePds } from "./testing/fakePds.js";

const OWNER = "did:plc:owner";
const GUEST = "did:plc:guest";
const SITE = "https://example.com";

const listed = (rkey: string, slug?: string, did = OWNER) => ({
  uri: `at://${did}/site.standard.document/${rkey}`,
  title: rkey,
  createdAt: "",
  ...(slug ? { slug } : {}),
});
const stored = (rkey: string) => ({ rkey, value: { title: rkey, path: "", site: "", publishedAt: "", updatedAt: "" } });

function serve(groups: Record<string, object[]>, { basePath = "blog", owner = ["a", "b"], guest = ["g"] } = {}) {
  const scribe = {
    domain: "example.com",
    basePath,
    title: "Mine",
    groups: Object.entries(groups).map(([slug, articles]) => ({ slug, title: slug, articles })),
  };
  const pds = fakePds({
    [OWNER]: {
      records: {
        "site.standard.publication": [{ rkey: "p", value: { url: SITE, name: "Mine", scribe } }],
        "site.standard.document": owner.map(stored),
      },
    },
    [GUEST]: { records: { "site.standard.document": guest.map(stored) } },
  });
  vi.stubGlobal("fetch", pds.fetch);
  return pds;
}

const page = (category: string, slug: string) => fetchDocumentPage(OWNER, SITE, slug, { category });

beforeEach(() => _clearAllCaches());
afterEach(() => vi.unstubAllGlobals());

describe("fetchDocumentPage", () => {
  it("returns the Document with its Publication, reading each once", async () => {
    const pds = serve({ essays: [listed("a", "hello")] });
    expect(await page("essays", "hello")).toMatchObject({
      status: "found",
      document: { title: "a" },
      publication: { name: "Mine" },
    });
    expect(pds.requests.filter((r) => r.includes("com.atproto.repo"))).toHaveLength(2);
  });

  it("says where a Document in another Category is", async () => {
    serve({ essays: [], news: [listed("a", "hello")] });
    expect(await page("essays", "hello")).toEqual({
      status: "moved",
      path: "/blog/news/hello",
      categorySlug: "news",
      documentSlug: "hello",
    });
  });

  it("has no base path in the address when the Publication has none", async () => {
    serve({ essays: [], news: [listed("a", "hello")] }, { basePath: "" });
    expect(await page("essays", "hello")).toMatchObject({ path: "/news/hello" });
  });

  it("also redirects from a Category that no longer exists", async () => {
    serve({ news: [listed("a", "hello")] });
    expect(await page("renamed", "hello")).toMatchObject({ status: "moved", path: "/blog/news/hello" });
  });

  // Reporting this as moved would redirect the page to itself forever.
  it("is a NotFoundError for a deleted Document that's still listed", async () => {
    serve({ essays: [listed("gone", "hello")] });
    await expect(page("essays", "hello")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("is a NotFoundError when no Category lists the slug", async () => {
    serve({ essays: [listed("a", "hello")] });
    await expect(page("essays", "nope")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("doesn't take a failing PDS for a missing Document", async () => {
    serve({ essays: [listed("a", "hello")] }).failWith(503);
    await expect(page("essays", "hello")).rejects.toBeInstanceOf(PdsFetchError);
  });

  it("shows the Category's own Document when another Category shares its slug", async () => {
    serve({ essays: [listed("g", "hello", GUEST)], news: [listed("a", "hello")] });
    expect(await page("essays", "hello")).toMatchObject({ status: "found", document: { title: "g" } });
  });

  it("prefers the owner's Document as the place it moved to (ADR 0006)", async () => {
    serve({ essays: [], guests: [listed("g", "hello", GUEST)], news: [listed("a", "hello")] });
    expect(await page("essays", "hello")).toMatchObject({ path: "/blog/news/hello" });
  });

  it("uses the rkey of a Document listed without a slug", async () => {
    serve({ essays: [], news: [listed("a")] });
    expect(await page("essays", "a")).toMatchObject({ path: "/blog/news/a", documentSlug: "a" });
  });

  it("keeps the address on this site, whatever a slug holds", async () => {
    serve({ essays: [], "/evil.example": [listed("a", "hello")] }, { basePath: "" });
    expect(await page("essays", "hello")).toMatchObject({ path: "/%2Fevil.example/hello" });
  });
});
