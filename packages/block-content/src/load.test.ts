import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { PdsFetchError, PdsUnreachableError } from "@skyscribe-sdk/core";
import { blockContentToHtml, loadBlockContent } from "./index.js";

const AUTHOR = { did: "did:plc:author", pds: "https://pds.test" };
const FILE_URL = "https://pds.test/xrpc/com.atproto.sync.getBlob?did=did%3Aplc%3Aauthor&cid=bafyfile";
const MB = 1024 * 1024;

const file = (mimeType = "application/json", size = 100) => ({
  $type: "blob",
  ref: { $link: "bafyfile" },
  mimeType,
  size,
});
const leafletPages = [{ blocks: [{ block: { $type: "pub.leaflet.blocks.text", plaintext: "Hi" } }] }];
const items = (app: string) => [{ $type: `${app}.block.text`, plaintext: "Hi" }];

const FORMATS: Array<[name: string, body: Record<string, unknown>, blocks: unknown[]]> = [
  ["Leaflet", { $type: "pub.leaflet.content", pages: [], blobPages: file() }, leafletPages],
  ["pckt", { $type: "blog.pckt.content", items: [], blob: file("text/plain") }, items("blog.pckt")],
  ["Offprint", { $type: "app.offprint.content", blob: file() }, items("app.offprint")],
];
const PCKT = FORMATS[1][1];

const answering = (body: ConstructorParameters<typeof Response>[0], init?: ResponseInit) => vi.fn(async (_url: string) => new Response(body, init));

describe("loadBlockContent", () => {
  describe.each(FORMATS)("%s", (_, body, blocks) => {
    it.each(["application/json", "text/plain", "application/octet-stream"])(
      "loads a separate file served as %s, ready to convert",
      async (type) => {
        const fetch = answering(JSON.stringify(blocks), { headers: { "content-type": type } });
        const before = structuredClone(body);

        const loaded = await loadBlockContent(body, { ...AUTHOR, fetch });

        expect(fetch.mock.calls).toEqual([[FILE_URL]]);
        expect(blockContentToHtml(loaded, AUTHOR)).toMatchObject({ ok: true, html: "<p>Hi</p>" });
        expect(body).toEqual(before);
      },
    );
  });

  it("reads characters outside ASCII as UTF-8", async () => {
    const fetch = answering(JSON.stringify([{ $type: "blog.pckt.block.text", plaintext: "é 😭" }]));
    const loaded = await loadBlockContent(PCKT, { ...AUTHOR, fetch });
    expect(blockContentToHtml(loaded, AUTHOR)).toMatchObject({ html: "<p>é 😭</p>" });
  });

  it("makes an article whose file holds no blocks empty, not still to load", async () => {
    const loaded = await loadBlockContent(PCKT, { ...AUTHOR, fetch: answering("[]") });
    expect(blockContentToHtml(loaded, AUTHOR)).toEqual({ ok: false, reason: "empty" });
  });

  it.each([
    ["a complete Leaflet body", { $type: "pub.leaflet.content", pages: leafletPages, blobPages: file() }],
    ["a complete pckt body", { $type: "blog.pckt.content", items: items("blog.pckt"), blob: file() }],
    ["a body with no blocks and no file", { $type: "app.offprint.content", items: [] }],
    ["a file it can't read the name of", { $type: "app.offprint.content", blob: { ref: 7 } }],
    ["another format", { $type: "at.markpub.markdown", blob: file() }],
    ["no $type", { blob: file() }],
    ["a string", "# Hi"],
    ["null", null],
    ["undefined", undefined],
  ])("returns %s unchanged, with no request", async (_, body) => {
    const fetch = answering("[]");
    expect(await loadBlockContent(body, { ...AUTHOR, fetch })).toBe(body);
    expect(fetch).not.toHaveBeenCalled();
  });

  describe("throws, rather than return part of a body,", () => {
    it.each([
      ["the PDS answers with an error", answering("{}", { status: 400, statusText: "Bad Request" })],
      ["the file isn't JSON", answering("<html>")],
      ["the file is cut short", answering('[{"$type":"blog.pckt.block.text"')],
      ["the file is empty", answering(null)],
      ["the file isn't a list", answering('{"items":[]}')],
      ["the list has no blocks in it", answering('[1,"two",null]')],
    ])("when %s", async (_, fetch) => {
      await expect(loadBlockContent(PCKT, { ...AUTHOR, fetch })).rejects.toBeInstanceOf(PdsFetchError);
    });

    it("when the PDS can't be reached", async () => {
      const fetch = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
      await expect(loadBlockContent(PCKT, { ...AUTHOR, fetch })).rejects.toBeInstanceOf(PdsUnreachableError);
    });

    it("when the file is over 5 MB, stopping there, whatever size the record states", async () => {
      let sent = 0;
      const endless = new ReadableStream<Uint8Array>({
        pull(controller) {
          sent++;
          controller.enqueue(new Uint8Array(MB).fill(32));
        },
      });
      const body = { $type: "blog.pckt.content", blob: file("text/plain", 10) };
      await expect(loadBlockContent(body, { ...AUTHOR, fetch: answering(endless) })).rejects.toThrow(/too large/);
      expect(sent).toBeLessThan(10);
    });
  });

  it("takes a file under 5 MB even when the record states more", async () => {
    const body = { $type: "blog.pckt.content", blob: file("text/plain", 50 * MB) };
    const fetch = answering(JSON.stringify(items("blog.pckt")));
    expect(blockContentToHtml(await loadBlockContent(body, { ...AUTHOR, fetch }), AUTHOR)).toMatchObject({ ok: true });
  });

  describe("without a fetch of the caller's", () => {
    const global = vi.fn();
    beforeEach(() => {
      global.mockReset();
      vi.stubGlobal("fetch", global);
    });
    afterEach(() => vi.unstubAllGlobals());

    it("uses core's, following the redirect Bluesky's PDSes answer with", async () => {
      global
        .mockResolvedValueOnce(new Response(null, { status: 307, headers: { location: "https://storage.test/file" } }))
        .mockResolvedValueOnce(new Response(JSON.stringify(items("blog.pckt"))));
      expect(blockContentToHtml(await loadBlockContent(PCKT, AUTHOR), AUTHOR)).toMatchObject({ html: "<p>Hi</p>" });
      expect(global.mock.calls.map(([url]) => String(url))).toEqual([FILE_URL, "https://storage.test/file"]);
    });

    it("refuses a redirect to a private address", async () => {
      global.mockResolvedValueOnce(new Response(null, { status: 307, headers: { location: "https://127.0.0.1/" } }));
      await expect(loadBlockContent(PCKT, AUTHOR)).rejects.toBeInstanceOf(PdsFetchError);
      expect(global).toHaveBeenCalledTimes(1);
    });
  });
});
