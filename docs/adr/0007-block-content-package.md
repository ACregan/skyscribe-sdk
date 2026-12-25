# ADR 0007 — Block Content is converted by its own package

**Status:** Accepted
**Date:** 2026-12-25

Many Documents on the AT Protocol network aren't written in HTML or Markdown. Leaflet, pckt and Offprint store Block Content: typed blocks holding plain text, with formatting given as byte ranges and images as blobs on the author's PDS. The SDK returns an empty body for these. skyscribe-app already converts all three for Import, and the SkyScribe Reader needs the same code. In a sample of 1,303 authors who use the `content` field, 813 used Leaflet, 239 pckt and 117 Offprint.

## Decision

A new package, `@skyscribe-sdk/block-content`, supported for every SDK user, not only for our own apps:

```ts
const body = await loadBlockContent(doc.rawContent, { did, pds });
const result = blockContentToHtml(body, { did, pds });
if (result.ok) {
  result.html; // also result.images and result.changes
} else {
  result.reason; // "unsupported" | "notLoaded" | "empty" | "tooLarge"
}
```

- **Its own package, not core.** Most SDK users show only their own SkyScribe Documents and shouldn't carry three other apps' formats. The fetch functions and adapters don't call it.
- **Three formats.** Leaflet, pckt and Offprint. Markdown and HTML already have good libraries; the docs show an example of each.
- **Core gains `rawContent`** on the Document that `fetchDocument` returns: the body exactly as stored, set only when it isn't SkyScribe's own HTML.
- **Loading and converting are separate.** Some long Documents keep their body in a separate file (about 1 in 6 pckt and Offprint authors have one; Leaflet, almost none). `loadBlockContent` fetches it, using core's safe fetch unless the caller passes its own `fetch`, and throws if that fails. `blockContentToHtml` is synchronous and never touches the network. If the loading step was skipped it says so (`"notLoaded"`) instead of returning an empty body.
- **It never throws on a strange body.** One author's odd record must not break a page.
- **Core exports `resolvePds`,** its cached lookup of the PDS address, so that callers can fill in `pds`. A `pds` field on the Document was the alternative; it would go stale in a caller's cache when an author moves.
- **Images** get the standard PDS blob address from `did` and `pds`. An optional `imageUrl` function overrides it, for sites with their own image resizer or CDN.
- **`changes` lists what was simplified or left out,** as codes with counts. The codes are public API. Wording for people stays with the caller.
- **Media become Embeds,** the same `<figure data-embed>` HTML SkyScribe writes, so `renderEmbeds` and `ScribeContent` play them. The code that writes an Embed moves from skyscribe-app into core, beside the code that reads it.
- **Bluesky posts become Embeds from their `at://` URI,** with no lookup. A caller that has fetched the posts can pass them in `posts` to fill in the text and author; `null` marks a post as missing, and it becomes a plain link.
- **Raw HTML is left out by default.** Leaflet has a block of HTML the author typed. It's dropped, and listed in `changes`, unless the caller passes `rawHtml: true`. Everything else the converter writes is escaped, with `http` and `https` links only. Other accounts' Documents should still be sanitised last, after Embeds are rendered (ADR 0006).
- **Fixed limits** on nesting, formatting per block and overall size, set well above any real Document. Today's converter overflows the stack on 3,000 nested lists. Past the nesting and formatting limits the text is kept and the loss is listed in `changes`; an oversized body returns `"tooLarge"`. A body file over 5 MB is refused. As in ADR 0006, they aren't options until someone needs one. They are in `limits.ts`, set from 18,450 real articles (largest real value in brackets): 32 levels of nesting (5), 1,000 pieces of formatting in a block (115), 2,000 characters in a link (825), 5 MB of body (1.4 MB) and 20 MB of HTML written, because a small body can repeat one long link many times. Footnotes aren't limited, because dropping one would lose text.
- **Loading a body file follows redirects, and nothing else does.** Bluesky's own PDSes answer `getBlob` with a redirect to their storage on another host: two thirds of the body files sampled. `pdsFetch` refuses redirects (ADR 0006), so it takes `followRedirects` for this one request. It follows at most three, each only to an `https` address on a public hostname with no port or credentials. An author can already point their PDS address at any such host, so this lets them reach nowhere new.
- **Simple HTML first.** The first release keeps the output Import uses today: captions as an italic line, footnotes as a Notes list, galleries as separate images, callouts as quotes, maths as LaTeX source. The docs say the exact HTML may improve between releases.

## Rejected

- **Converting inside `fetchDocument`:** core would need to know every app's format.
- **One function that loads and converts:** every conversion would be asynchronous, though most need no fetch, and the app has to look up Bluesky posts between the two steps.
- **Finished `<iframe>` players:** sanitisers strip them, and skyscribe-app's editor needs Embeds.
- **A sanitiser in the package:** ADR 0006 already decided the SDK ships none.

## Consequences

- Release order: core (a minor) and `block-content` 0.1.0 together, with a docs page and README; then the Reader; then skyscribe-app's Import, which deletes its own copy; then 1.0.0.
- The app and the Reader sanitise already, so both pass `rawHtml: true`.
- Better captions, footnotes, galleries and callouts, and perhaps maths, come after the first release. Each also needs support in `@skyscribe-sdk/styles` and the Reader's sanitiser, and a simplifying step in Import, because the editor can't hold them.

*Amended 2026-12-25 (1.0.0):* released as stable, with the Reader and skyscribe-app both running on it. The function, option, `changes` and `reason` names are final; changing one takes a new major. The two hyphenated reasons became `notLoaded` and `tooLarge`, to match the `changes` codes.
