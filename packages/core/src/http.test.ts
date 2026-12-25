import { describe, it, expect, vi, beforeEach } from "vitest";
import { pdsFetch } from "./http.js";
import { PdsUnreachableError } from "./errors.js";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

beforeEach(() => {
  mockFetch.mockReset();
});

describe("pdsFetch", () => {
  it("returns the Response as-is on success, including a non-ok response", async () => {
    const response = { ok: false, status: 500, statusText: "Server Error" };
    mockFetch.mockResolvedValueOnce(response);

    const result = await pdsFetch("https://example.com");

    expect(result).toBe(response);
  });

  it("wraps a connection-level failure in PdsUnreachableError", async () => {
    const cause = new TypeError("fetch failed");
    mockFetch.mockRejectedValueOnce(cause);

    const error = await pdsFetch("https://example.com").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PdsUnreachableError);
    expect((error as PdsUnreachableError).message).toContain("https://example.com");
    expect((error as PdsUnreachableError).cause).toBe(cause);
  });

  it("rethrows an AbortError unchanged", async () => {
    const abortError = new DOMException("Aborted", "AbortError");
    mockFetch.mockRejectedValueOnce(abortError);

    await expect(pdsFetch("https://example.com")).rejects.toBe(abortError);
  });
});

describe("pdsFetch limits (ADR 0006)", () => {
  const stream = (chunks: number, size: number) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < chunks; i++) controller.enqueue(new Uint8Array(size));
        controller.close();
      },
    });

  it("refuses redirects", async () => {
    mockFetch.mockResolvedValueOnce(new Response("{}"));
    await pdsFetch("https://example.com");
    expect(mockFetch.mock.calls[0][1]).toMatchObject({ redirect: "error" });
  });

  it("refuses a body over 5 MB, even without a Content-Length", async () => {
    mockFetch.mockResolvedValueOnce(new Response(stream(6, 1024 * 1024)));
    await expect(pdsFetch("https://example.com")).rejects.toThrow(/too large/);
  });

  it("refuses a declared Content-Length over 5 MB before reading", async () => {
    mockFetch.mockResolvedValueOnce(new Response("{}", { headers: { "content-length": String(6 * 1024 * 1024) } }));
    await expect(pdsFetch("https://example.com")).rejects.toThrow(/too large/);
  });

  it("returns a body under the cap unchanged", async () => {
    mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
    const res = await pdsFetch("https://example.com");
    expect(await res.json()).toEqual({ ok: 1 });
  });

  it("gives up after 10 s, as an unreachable PDS", async () => {
    const timer = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timer.signal);
    mockFetch.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))),
    );
    const pending = pdsFetch("https://example.com").catch((e: unknown) => e);
    timer.abort(new DOMException("The operation timed out.", "TimeoutError"));
    expect(await pending).toBeInstanceOf(PdsUnreachableError);
    expect(timeout).toHaveBeenCalledWith(10_000);
    timeout.mockRestore();
  });
});

describe("pdsFetch with the caller's own fetch (ADR 0007)", () => {
  const url = "https://example.com/file";

  it("makes the request with it, by address alone, and not with the global one", async () => {
    const own = vi.fn(async () => new Response("mine"));
    expect(await (await pdsFetch(url, { fetch: own })).text()).toBe("mine");
    expect(own.mock.calls).toEqual([[url]]);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("still refuses a body over 5 MB, and says when the server can't be reached", async () => {
    const large = async () => new Response(new Uint8Array(5 * 1024 * 1024 + 1));
    await expect(pdsFetch(url, { fetch: large })).rejects.toThrow(/too large/);
    const down = async () => {
      throw new TypeError("fetch failed");
    };
    await expect(pdsFetch(url, { fetch: down })).rejects.toBeInstanceOf(PdsUnreachableError);
  });
});

describe("pdsFetch following redirects (ADR 0007)", () => {
  const url = "https://pds.example.com/xrpc/com.atproto.sync.getBlob?cid=c";
  const to = (location: string, status = 307) => new Response(null, { status, headers: { location } });
  const follow = () => pdsFetch(url, { followRedirects: true });

  it("follows one to another public https host, as Bluesky's PDSes send files", async () => {
    mockFetch
      .mockResolvedValueOnce(to("https://bucket.storage.example/file?signature=abc"))
      .mockResolvedValueOnce(new Response("file"));
    expect(await (await follow()).text()).toBe("file");
    expect(mockFetch.mock.calls.map(([to]) => String(to))).toEqual([
      url,
      "https://bucket.storage.example/file?signature=abc",
    ]);
    expect(mockFetch.mock.calls[0][1]).toMatchObject({ redirect: "manual", signal: expect.any(AbortSignal) });
  });

  it.each([
    "http://storage.example/file",
    "https://127.0.0.1/file",
    "https://[::1]/file",
    "https://localhost/file",
    "https://metadata.internal/file",
    "https://printer.local/file",
    "https://storage.example:8443/file",
    "https://user:pass@storage.example/file",
    "file:///etc/passwd",
    "https://",
  ])("refuses one to %s", async (location) => {
    mockFetch.mockResolvedValueOnce(to(location));
    await expect(follow()).rejects.toMatchObject({ name: "PdsFetchError", message: expect.stringMatching(/redirect/) });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("checks every hop, and gives up after three", async () => {
    mockFetch.mockResolvedValueOnce(to("https://a.example/")).mockResolvedValueOnce(to("https://127.0.0.1/"));
    await expect(follow()).rejects.toThrow(/redirect/);
    mockFetch.mockReset();
    mockFetch.mockImplementation(async () => to("https://a.example/"));
    await expect(follow()).rejects.toThrow(/redirect/);
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });

  it("leaves it to a browser, which hides where a redirect goes", async () => {
    const hidden = { type: "opaqueredirect", status: 0, headers: new Headers(), body: null };
    mockFetch.mockResolvedValueOnce(hidden).mockResolvedValueOnce(new Response("file"));
    expect(await (await follow()).text()).toBe("file");
    expect(mockFetch.mock.calls[1][1]).toMatchObject({ redirect: "follow" });
  });
});
