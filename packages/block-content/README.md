# @skyscribe-sdk/block-content

[![npm](https://img.shields.io/npm/v/@skyscribe-sdk/block-content)](https://www.npmjs.com/package/@skyscribe-sdk/block-content)
[![license](https://img.shields.io/badge/license-MIT-blue)](https://github.com/ACregan/skyscribe-sdk/blob/main/LICENSE)

Turns [Leaflet](https://leaflet.pub), [pckt](https://pckt.blog) and [Offprint](https://offprint.app) articles into HTML.

These apps publish [site.standard](https://standard.site) Documents on the AT Protocol, but store them as Block Content (a list of typed blocks), not HTML. This package converts all three formats. Its only dependency is [`@skyscribe-sdk/core`](https://www.npmjs.com/package/@skyscribe-sdk/core), which fetches the Documents.

> The exact HTML may improve in any release, so don't rely on it staying the same character for character.

Full documentation: [guide](https://sdk.skyscribe.app/guides/block-content) · [API reference](https://sdk.skyscribe.app/api/block-content)

## Installation

```bash
npm install @skyscribe-sdk/block-content @skyscribe-sdk/core
```

## Usage

Load, convert, render the Embeds, then sanitise, in that order:

```ts
import { renderEmbeds, resolvePds, type StandardDocument } from "@skyscribe-sdk/core";
import { blockContentToHtml, loadBlockContent } from "@skyscribe-sdk/block-content";
import { sanitizeDocument } from "./sanitizeDocument";

export async function documentHtml(document: StandardDocument): Promise<string | null> {
  let html = document.content; // SkyScribe's own Documents are already HTML

  if (document.rawContent !== undefined) {
    const did = document.uri.split("/")[2];
    const pds = await resolvePds(did);

    const body = await loadBlockContent(document.rawContent, { did, pds });
    const result = blockContentToHtml(body, { did, pds });
    if (!result.ok) return null; // result.reason says why
    html = result.html;
  }

  return sanitizeDocument(renderEmbeds(html));
}
```

```ts
import { fetchDocument } from "@skyscribe-sdk/core";

const html = await documentHtml(await fetchDocument("alice.example.com", "3mp4hfovqib2h"));
```

**This package doesn't sanitise.** It escapes text and keeps only `http` and `https` links, but other accounts' Documents should still go through a sanitiser, last of all. `sanitizeDocument` above is the DOMPurify configuration in [Rendering other accounts' Documents](https://sdk.skyscribe.app/guides/other-accounts), which keeps the Embeds' players.

## `loadBlockContent(body, options)`

Some long Documents keep their body in a separate file on the author's PDS. This fetches it. Any other body is returned unchanged, with no request. It throws core's `PdsFetchError` or `PdsUnreachableError` if the file can't be loaded.

| Option | |
| ------ | --- |
| `did`, `pds` | The author's DID, and their PDS's address from core's `resolvePds` |
| `fetch` | Your own function to make the request. It must follow redirects: Bluesky's servers answer with one |

## `blockContentToHtml(body, options)`

Synchronous, makes no requests, and never throws because of what the body holds.

| Option | |
| ------ | --- |
| `did`, `pds` | As above. Images load from the author's PDS |
| `imageUrl` | `(blob) => string`: load images from your own resizer or CDN instead |
| `posts` | Bluesky posts you've already fetched, by `at://` URI, to put their text in the HTML. `null` marks a missing one |
| `rawHtml` | Keep HTML the author typed. Off by default; only turn it on if you sanitise |

It returns `{ ok: true, html, images, changes }`, or `{ ok: false, reason }`:

- `images`: the image blobs the HTML shows, once each.
- `changes`: what was simplified or left out, as `{ kind, count }`. The kinds are `noPlayer`, `missingImage`, `missingPost`, `gallery`, `footnote`, `math`, `callout`, `button`, `page`, `canvas`, `rawHtml`, `nesting`, `formatting` and `unsupportedBlock`: [what each one means](https://sdk.skyscribe.app/api/block-content#what-changes-can-hold).
- `reason`: `unsupported` (another format), `notLoaded` (use `loadBlockContent` first), `empty` or `tooLarge`.

Fixed [limits](https://sdk.skyscribe.app/api/block-content#limits) on nesting, formatting and size, far above any real article, stop a hostile one from hanging your server.

## Markdown and HTML

Other apps store Markdown or HTML, which this package leaves to ordinary libraries. The guide has [a short example of each](https://sdk.skyscribe.app/guides/block-content#markdown-and-html-bodies).

## License

[MIT](https://github.com/ACregan/skyscribe-sdk/blob/main/LICENSE)
