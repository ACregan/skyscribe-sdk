---
"@skyscribe-sdk/core": minor
---

Support for Documents written in other apps (ADR 0007).

- `fetchDocument` and `fetchDocumentBySlug` return `rawContent`: the body exactly as stored, when it isn't SkyScribe's own HTML. `content` is unchanged, and listings leave it out.
- `embedHtml` writes an Embed as the stored HTML that `renderEmbeds` reads, and `readEmbed` reads it back from a page.
- `mediaEmbed` turns a player or page address into the matching Embed, or a link card when there's no player for it. `linkCardEmbed`, `guessEmbedKind`, `blueskyPostUris` and `EMBED_KIND_LABEL` are exported too.
- `pdsFetch` is exported: the bounded fetch the SDK makes its own requests with. It can also make them with a `fetch` of yours, keeping the 5 MB limit and the typed errors. For files, `followRedirects` follows up to three redirects to public `https` addresses; without it, redirects are still refused.
