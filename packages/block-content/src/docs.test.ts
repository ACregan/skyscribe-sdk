// @vitest-environment jsdom
/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ts from "typescript";
import DOMPurify from "dompurify";
import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import * as core from "@skyscribe-sdk/core";
import * as blockContent from "./index.js";
import type { BlockContentChangeKind, BlockContentOptions, BlockContentResult, LoadBlockContentOptions } from "./index.js";
import { MAX_FORMATTING, MAX_LINK_LENGTH, MAX_NESTING } from "./limits.js";
import leafletRecord from "./__fixtures__/leaflet.json";

// sdk.skyscribe.app's examples, run exactly as the pages print them, so
// what developers copy is what's tested. The reference page must also list
// the whole public API.

const read = (path: string) => readFileSync(resolve(__dirname, "../../..", path), "utf8");
const guide = read("apps/docs/app/content/guides/block-content.mdx");
const reference = read("apps/docs/app/content/api/block-content.mdx");
const otherAccounts = read("apps/docs/app/content/guides/other-accounts.mdx");
const readme = read("packages/block-content/README.md");

/** The first ts example after a heading, as a function returning what it
 * exports. */
function example(page: string, heading: string, exported: string, scope: Record<string, unknown>) {
  const source = page.split(`\n## ${heading}\n`)[1].match(/```ts\n([\s\S]*?)```/)![1];
  const body = ts.transpileModule(source.replace(/^import .*$/gm, "").replace(/^export /gm, ""), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function(...Object.keys(scope), `${body}\nreturn ${exported};`)(...Object.values(scope));
}

const sanitizeDocument = example(otherAccounts, "A sanitiser that keeps Embeds", "sanitizeDocument", {
  DOMPurify,
  ...core,
});

const DID = "did:plc:author";
const URI = `at://${DID}/site.standard.document/3abc`;
const scribe = (html: string) => ({ uri: URI, content: html }) as core.StandardDocument;
const foreign = (rawContent: unknown) => ({ uri: URI, content: "", rawContent }) as core.StandardDocument;
const page = (...blocks: unknown[]) => ({
  $type: "pub.leaflet.content",
  pages: [{ blocks: blocks.map((block) => ({ block })) }],
});

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);
beforeEach(() => {
  mockFetch.mockReset();
  mockFetch.mockImplementation(async (url: string | URL) => {
    const { host, pathname } = new URL(url);
    if (host === "plc.directory") {
      return Response.json({ id: DID, service: [{ id: "#atproto_pds", serviceEndpoint: "https://pds.example.com" }] });
    }
    if (host === "pds.example.com" && pathname.endsWith("getBlob")) {
      return Response.json([{ $type: "blog.pckt.block.text", plaintext: "From a file" }]);
    }
    if (pathname.endsWith("getPosts")) {
      const uri = new URL(url).searchParams.getAll("uris")[0];
      return Response.json({
        posts: [{ uri, author: { handle: "alice.example.com", displayName: "Alice" }, record: { text: "Hello", createdAt: "2026-11-02T10:00:00Z" } }],
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
});

describe.each([
  ["the guide", guide, "A complete example"],
  ["the README", readme, "Usage"],
])("the complete example in %s", (_, source, heading) => {
  const documentHtml = example(source, heading, "documentHtml", { ...core, ...blockContent, sanitizeDocument }) as (
    document: core.StandardDocument,
  ) => Promise<string | null>;

  it("shows a Leaflet article, with its images and players", async () => {
    const html = await documentHtml(foreign(leafletRecord.content));
    expect(html).toContain("<h2>A header block</h2>");
    expect(html).toContain('src="https://pds.example.com/xrpc/com.atproto.sync.getBlob?did=did%3Aplc%3Aauthor&amp;cid=');
    expect(html).toContain("scribe-embed-poster");
  });

  it("loads a body kept in a separate file", async () => {
    const blob = { $type: "blob", ref: { $link: "cid" }, mimeType: "application/json", size: 9 };
    expect(await documentHtml(foreign({ $type: "blog.pckt.content", blob }))).toBe("<p>From a file</p>");
  });

  it("shows SkyScribe's own Documents, with no request", async () => {
    expect(await documentHtml(scribe("<p>Hi</p>"))).toBe("<p>Hi</p>");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("gives null for a body it can't convert", async () => {
    expect(await documentHtml(foreign({ $type: "com.example.other" }))).toBeNull();
  });

  it("sanitises last, after the Embeds are rendered", async () => {
    const attack = `<p title="<figure data-embed='link'><img src=x onerror=alert(1)>">x</p></figure><script>alert(1)</script>`;
    const template = document.createElement("template");
    template.innerHTML = (await documentHtml(scribe(attack)))!;
    expect(template.content.querySelector("script, [onerror]")).toBeNull();
  });
});

describe("the guide's Bluesky posts example", () => {
  const fetchPosts = example(guide, "Bluesky posts", "fetchPosts", { ...core }) as (
    body: unknown,
  ) => Promise<Map<string, core.EmbedData | null>>;
  const uri = "at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3mxovjfvv4s2f";
  const gone = "at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3mxovjfvv4s2g";
  const post = (postUri: string) => ({ $type: "pub.leaflet.blocks.bskyPost", postRef: { uri: postUri } });

  it("puts the posts' text in the HTML, and marks a missing one", async () => {
    const body = page(post(uri), post(gone));
    const result = blockContent.blockContentToHtml(body, {
      did: DID,
      pds: "https://pds.example.com",
      posts: await fetchPosts(body),
    });
    expect(result).toMatchObject({ ok: true, changes: [{ kind: "missingPost", count: 1 }] });
    expect(result.ok && result.html).toContain(
      '<a href="https://bsky.app/profile/alice.example.com/post/3mxovjfvv4s2f"><strong>Alice (@alice.example.com)</strong><span>Hello</span><time datetime="2026-11-02T10:00:00Z">2nd Nov 2026</time></a>',
    );
  });

  it("asks for no posts when there are none", async () => {
    expect((await fetchPosts(page())).size).toBe(0);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe("the guide's Markdown and HTML example", () => {
  const otherHtml = example(guide, "Markdown and HTML bodies", "otherHtml", { micromark, gfm, gfmHtml }) as (
    rawContent: unknown,
  ) => string | null;

  it.each([
    ["Markdown", { $type: "com.example.markdown", markdown: "**Hi**" }, "<p><strong>Hi</strong></p>"],
    ["MarkPub", { $type: "at.markpub.markdown", text: { markdown: "~~Hi~~" } }, "<p><del>Hi</del></p>"],
    ["HTML", { $type: "com.example.html", html: "<p>Hi</p>" }, "<p>Hi</p>"],
  ])("converts %s", (_, body, html) => {
    expect(otherHtml(body)).toBe(html);
  });

  it.each([[undefined], [null], ["text"], [{ $type: "com.example.other", text: 7 }]])("gives null for %j", (body) => {
    expect(otherHtml(body)).toBeNull();
  });
});

describe("the reference page and README list all of it", () => {
  // Typed, so a new one fails the typecheck until it's added here.
  const CHANGES: Record<BlockContentChangeKind, true> = {
    noPlayer: true, missingImage: true, gallery: true, footnote: true, math: true, callout: true, button: true,
    page: true, canvas: true, missingPost: true, rawHtml: true, nesting: true, formatting: true, unsupportedBlock: true,
  };
  const REASONS: Record<Extract<BlockContentResult, { ok: false }>["reason"], true> = {
    unsupported: true, "not-loaded": true, empty: true, "too-large": true,
  };
  const OPTIONS: Record<keyof BlockContentOptions | keyof LoadBlockContentOptions, true> = {
    did: true, pds: true, fetch: true, imageUrl: true, posts: true, rawHtml: true,
  };

  it.each(Object.keys({ ...CHANGES, ...REASONS, ...OPTIONS }))("%s", (name) => {
    expect(reference).toMatch(new RegExp(`^\\| \`${name}\` \\|`, "m"));
    expect(readme).toContain(`\`${name}\``);
  });

  it.each([MAX_NESTING, MAX_FORMATTING, MAX_LINK_LENGTH])("the limit of %d", (limit) => {
    expect(reference).toContain(`| ${limit.toLocaleString("en-GB")} `);
  });

  it("every exported function", () => {
    for (const name of Object.keys(blockContent)) expect(reference).toContain(`### \`${name}\``);
  });
});
