import { describe, it, expect, vi, beforeEach } from "vitest";
import { resolveIdentifier, resolvePds, _clearCaches } from "./resolve.js";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

beforeEach(() => {
  mockFetch.mockReset();
  _clearCaches();
});

describe("resolveIdentifier", () => {
  it("returns DID unchanged when already a DID", async () => {
    const did = "did:plc:abc123";
    expect(await resolveIdentifier(did)).toBe(did);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("resolves a handle to a DID", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ did: "did:plc:resolved" }),
    });

    const result = await resolveIdentifier("alice.bsky.social");
    expect(result).toBe("did:plc:resolved");
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("alice.bsky.social"),
      expect.any(Object)
    );
  });

  it("caches handle resolution — only one fetch for the same handle", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ did: "did:plc:abc123" }),
    });

    await resolveIdentifier("alice.bsky.social");
    await resolveIdentifier("alice.bsky.social");

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("throws PdsFetchError when handle resolution fails", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, statusText: "Not Found" });
    await expect(resolveIdentifier("unknown.handle")).rejects.toMatchObject({
      name: "PdsFetchError",
      message: expect.stringContaining("Failed to resolve handle"),
    });
  });

  it("throws PdsUnreachableError when the connection itself fails", async () => {
    mockFetch.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(resolveIdentifier("unknown.handle")).rejects.toMatchObject({
      name: "PdsUnreachableError",
    });
  });
});

describe("resolvePds", () => {
  it("fetches PDS from plc.directory for did:plc", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: "did:plc:abc123",
        service: [
          { id: "#atproto_pds", serviceEndpoint: "https://bsky.social" },
        ],
      }),
    });

    const result = await resolvePds("did:plc:abc123");
    expect(result).toBe("https://bsky.social");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://plc.directory/did%3Aplc%3Aabc123",
      expect.any(Object)
    );
  });

  it("fetches PDS from well-known URL for did:web", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: "did:web:example.com",
        service: [
          { id: "#atproto_pds", serviceEndpoint: "https://pds.example.com" },
        ],
      }),
    });

    const result = await resolvePds("did:web:example.com");
    expect(result).toBe("https://pds.example.com");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://example.com/.well-known/did.json",
      expect.any(Object)
    );
  });

  it("caches PDS resolution — only one fetch for the same DID", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: "did:plc:abc123",
        service: [{ id: "#atproto_pds", serviceEndpoint: "https://bsky.social" }],
      }),
    });

    await resolvePds("did:plc:abc123");
    await resolvePds("did:plc:abc123");

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("throws PdsFetchError when DID document has no PDS service", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: "did:plc:abc123", service: [] }),
    });

    await expect(resolvePds("did:plc:abc123")).rejects.toMatchObject({
      name: "PdsFetchError",
      message: expect.stringContaining("No PDS service found"),
    });
  });

  it("throws for unsupported DID methods", async () => {
    await expect(resolvePds("did:key:abc123")).rejects.toThrow(
      "Unsupported DID method"
    );
  });
});

describe("resolvePds endpoint checks (ADR 0006)", () => {
  const didDoc = (id: string, serviceEndpoint: unknown) => ({
    ok: true,
    json: async () => ({ id, service: [{ id: "#atproto_pds", serviceEndpoint }] }),
  });

  it("refuses a DID document for another DID", async () => {
    mockFetch.mockResolvedValueOnce(didDoc("did:plc:someone-else", "https://bsky.social"));
    await expect(resolvePds("did:plc:abc123")).rejects.toThrow(/not did:plc:abc123/);
  });

  for (const endpoint of [
    "http://pds.example.com",
    "https://127.0.0.1",
    "https://[::1]",
    "https://169.254.169.254",
    "https://localhost",
    "https://pds.internal",
    "https://printer.local",
    "https://pds.example.com:8443",
    "https://user:pw@pds.example.com",
    "https://pds.example.com/?x=1",
    "https://intranet",
    42,
  ]) {
    it(`refuses the endpoint ${String(endpoint)}`, async () => {
      mockFetch.mockResolvedValueOnce(didDoc("did:plc:abc123", endpoint));
      await expect(resolvePds("did:plc:abc123")).rejects.toThrow(/Unusable PDS endpoint/);
    });
  }

  it("accepts an https endpoint on a public hostname, trailing slash dropped", async () => {
    mockFetch.mockResolvedValueOnce(didDoc("did:plc:abc123", "https://morel.us-east.host.bsky.network/"));
    expect(await resolvePds("did:plc:abc123")).toBe("https://morel.us-east.host.bsky.network");
  });

  for (const did of ["did:web:localhost%3A2583", "did:web:127.0.0.1", "did:web:example.com:user:alice", "did:web:intranet"]) {
    it(`refuses ${did} without fetching`, async () => {
      await expect(resolvePds(did)).rejects.toThrow(/Unsupported did:web host/);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  }
});
