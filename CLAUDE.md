# SkyScribe SDK

A monorepo of packages for reading SkyScribe content from the AT Protocol. Authors write articles in [SkyScribe](https://skyscribe.app) (or the older Scribe CMS, which writes the same records); this SDK is for developers who want to display that content on an SDK-driven website. Formerly the Scribe ATP SDK (`@scribe-atp/*`); see [ADR 0003](./docs/adr/0003-migrate-to-skyscribe-sdk.md) for the migration plan.

## Project documentation

| File | Purpose |
| ---- | ------- |
| `CLAUDE.md` | This file — architecture, patterns, and conventions |
| `DEVELOPER_NOTES.md` | Day-to-day development workflow, changeset process, key commands |
| `UBIQUITOUS_LANGUAGE.md` | Shared vocabulary across the codebase and documentation |

## The SkyScribe Reader copies the docs header

skyscribe-site's Reader (`reader.skyscribe.app`, its ADR 0022) draws the same
header as these docs (`apps/docs/app/layout/DocsLayout` and its `SearchBar`),
copied into its `app/components/ReaderHeader/`, with a READER badge where the
docs say SDK. Change them together, in the same arc.

## Packages

| Package | Path | Purpose |
| ------- | ---- | ------- |
| `@skyscribe-sdk/core` | `packages/core` | Pure TS fetch functions, PDS resolution, feed/sitemap generation, types. No framework deps. |
| `@skyscribe-sdk/block-content` | `packages/block-content` | Turns Leaflet, pckt and Offprint bodies (`rawContent`) into HTML. Depends on core only (ADR 0007). |
| `@skyscribe-sdk/react` | `packages/react` | React hooks (`usePublication`, `useDocument`, `useDocumentBySlug`) wrapping core. |
| `@skyscribe-sdk/react-router-framework` | `packages/react-router-framework` | Loader factories for React Router v7/v8 framework mode. |
| `@skyscribe-sdk/angular` | `packages/angular` | Angular service (`ScribeService`) and injection functions (`injectPublication`, `injectDocument`, `injectDocumentBySlug`). |
| `@skyscribe-sdk/next` | `packages/next` | Next.js 13+ App Router adapter — `createScribePublication` factory for `generateStaticParams` and `generateMetadata`. |
| `@skyscribe-sdk/vue` | `packages/vue` | Vue 3 composables (`useScribePublication`, `useScribeDocument`, `useScribeDocumentBySlug`). |
| `@skyscribe-sdk/nuxt` | `packages/nuxt` | Nuxt 3 and 4 module — wraps vue composables with `useAsyncData` and configures auto-imports. |

`@skyscribe-sdk/social` (`packages/social`, React buttons) and `@skyscribe-sdk/styles` (`packages/styles`, CSS) stand alone.

All framework adapters are thin wrappers around `@skyscribe-sdk/core`. New adapters should follow the same pattern: framework-idiomatic reactivity on top of the core fetch functions, with `AbortController` cleanup.

## CI/CD

GitLab CI. All jobs must include the runner tag:

```yaml
tags:
  - SERVER-docker-runner
```

Add this to the `default` block in `.gitlab-ci.yml` so it applies to every job automatically.

### Dependency updates (Renovate)

The scheduled `renovate` job (`SCHEDULED_JOB=renovate`) opens one grouped minor/patch MR on Mondays; majors wait on the Dependency Dashboard issue until approved there. Rules (`renovate.json`): the published packages' ranges and all `peerDependencies` are never touched (only the lockfile moves), the `@skyscribe-sdk/*` packages are left to changesets, Vite and Vitest move together, TypeScript stays below 7, and CI stays on Node 22, the lowest version `engines` supports. A second Monday MR, **lock file maintenance**, regenerates `package-lock.json`: Renovate can't see in-range updates inside npm workspaces (it reads locked versions only for the root `package.json`), so that MR is how `apps/docs` and the packages' dev dependencies move. So a Renovate MR needs no changeset and no npm publish. To regenerate the lockfile by hand, use `npx -y npm@11 install --package-lock-only` and check it with `npx -y npm@10 ci` (what CI runs): npm 10 crashes resolving the tree since Vitest 4, and npm 12 refuses Nuxt's remote tarball (`EALLOWREMOTE`). When one changes the docs app's dependencies (lock file maintenance usually does), run `docs:deploy` after merging.

Supporting a new framework major (a "Next 16" dashboard item, say) is a release, not a Renovate merge: approve it, check the adapter against it, widen the peer range by hand and add a changeset.

## Stack

- **TypeScript** — strict mode; ESM + CJS dual output via `tsup`
- **npm workspaces** — monorepo; packages linked locally during development
- **Vitest** — unit tests; `fetch` is mocked at the test level. For anything that reads records, use `packages/core/src/testing/fakePds.ts`, which answers with real servers' status codes, and test through core's public functions
- **@testing-library/react** — component/hook tests in `packages/react`
- **@vue/test-utils** — component/composable tests in `packages/vue`
- **zone.js + TestBed** — Angular testing in `packages/angular`

Each package has its own `package.json`, `tsconfig.json`, and `tsup.config.ts`. The root `package.json` holds dev tooling only.

## AT Protocol background

Scribe stores content in two collections on the author's Personal Data Server (PDS):

**Golden rule: top-level fields must comply with the site.standard lexicon spec. Any Scribe-specific data that is not in the spec goes inside the `scribe` extension object — never at the top level.**

**`site.standard.publication`** — site manifest (rkey = TID):
```ts
{
  // SPEC — top-level only
  $type: "site.standard.publication",

  // SCRIBE EXTENSION — all site metadata lives here
  scribe: {
    domain: string,      // domain name e.g. "norobots.blog" (→ StandardPublication.domain)
    basePath: string,    // path prefix e.g. "blog" — empty string if none (→ StandardPublication.basePath)
    title: string,
    description?: string,
    splashImageUrl?: string,
    logoImageUrl?: string,
    groups: Array<{
      slug: string,
      title: string,
      articles: ArticleRef[],  // cached snapshots — no N+1 fetches needed (→ Category.documents: DocumentRef[])
    }>,
    ungroupedArticles: ArticleRef[],  // legacy — no current write path populates this; always empty (ADR 0013)
    createdAt: string,
    updatedAt: string,
  },
}
```

**`site.standard.document`** — all articles (rkey = TID):
```ts
{
  // SPEC — top-level only, per site.standard.document lexicon
  $type: "site.standard.document",
  site: string,          // ADR 0013 — the sole loose-vs-published signal. Either the owning
                         // publication's AT URI ("at://did:plc:.../site.standard.publication/3abc")
                         // once published, or a loose reader URL
                         // ("https://reader.scribe-atp.app/{did}/site.standard.document/{rkey}")
                         // before publish. Never a bare domain string.
  title: string,
  publishedAt?: string,  // ISO 8601 — omitted if blank
  path?: string,         // full URL path e.g. "/blog/my-article"
  description?: string,
  coverImage?: blob,     // <1MB thumbnail
  content?: { $type: "app.scribe.content.html", html: string },
  textContent?: string,  // HTML stripped to plaintext
  bskyPostRef?: { uri: string, cid: string },
  tags?: string[],
  contributors?: { did: string; role?: string; displayName?: string }[],
  updatedAt?: string,

  // SCRIBE EXTENSION — Scribe-specific fields not in the spec
  scribe: {
    domain?: string,        // domain name e.g. "norobots.blog" — omitted while loose (ADR 0013)
    createdAt: string,      // ISO 8601 — article creation date
    coverImageUrl?: string, // source URL for the cover image (→ StandardDocument.coverImageUrl)
    canonicalUrl?: string,  // fully-qualified article URL (→ StandardDocument.canonicalUrl) — omitted while loose
    seo?: { title?: string, description?: string, noindex?: true }, // SEO Settings (ADR 0004) → StandardDocument.seo, via readDocumentSeo (invalid/over-long values dropped)
  },
}
```

Document state (ADR 0013 — two states, not three):
- **Draft** — `site` holds a loose reader URL; not referenced by any `site.standard.publication` record at all
- **Published** — `site` holds the owning publication's AT URI; referenced in that publication's `scribe.groups[].articles`

An article belongs to at most one publication at a time. The old middle state (`referenced in scribe.ungroupedArticles`, assigned to a site but not yet grouped) no longer exists — assignment and grouping happen together, atomically, at publish time. `ungroupedArticles` remains in the schema for backwards compatibility but no current write path populates it.

`app.scribe.article` and `app.scribe.site` are **legacy collections — no longer used**. All content is in `site.standard.document` and `site.standard.publication`.

**Document ref** — cached snapshot stored inside a publication record (the record's shape; the SDK returns it as a `DocumentRef`, with `splashImageUrl` renamed `coverImageUrl`):
```ts
{
  uri: string,           // full AT URI e.g. at://did/site.standard.document/3mp4hfovqib2h
  title: string,
  slug?: string,         // human-readable slug stored inside the document record
  splashImageUrl: string | null,
  description?: string | null,
  tags?: string[],
  createdAt: string,
  publishedAt?: string,
  updatedAt?: string,
  canonicalElsewhere?: true, // imported, original kept as canonical: sitemaps skip it
  noindex?: true,            // its SEO Settings ask for noindex: sitemaps skip it (ADR 0004)
}
```

**SEO Settings** (ADR 0004): the meta helpers (`generateDocumentMeta`, Next's `documentMetadata`/`generateDocumentMetadata`, Nuxt's `documentSeoMeta`) apply `StandardDocument.seo` themselves, and `getSitemapEntries` skips `noindex` refs. skyscribe-app and skyscribe-site keep their own copies of the same rules and limits (200 / 500 characters): change all three together.

AT Protocol repos are **publicly readable without authentication**. No OAuth required for reading.

## PDS resolution — the critical fix

The previous implementation in `scribe-cms.app/app/hooks/` hardcoded `https://public.api.bsky.app` for all XRPC calls. This proxies correctly for `did:plc` accounts on bsky.social but **fails for `did:web` and self-hosted PDS instances**.

The correct flow is:

### Step 1 — resolve handle to DID (if needed)

If `author` is a handle (no `did:` prefix), call `resolveHandle`:
```
GET https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle={handle}
→ { did: "did:plc:..." }
```

Handles can be accepted as a convenience; DIDs are the stable identity.

### Step 2 — resolve DID to PDS endpoint

DID document shape:
```json
{
  "id": "did:plc:...",
  "service": [
    { "id": "#atproto_pds", "type": "AtprotoPersonalDataServer", "serviceEndpoint": "https://bsky.social" }
  ]
}
```

**`did:plc`** — fetch from the PLC directory:
```
GET https://plc.directory/{did}
```

**`did:web`** — construct the well-known URL:
```
GET https://{did-without-did:web:}/.well-known/did.json
```

Find the service entry with `id === "#atproto_pds"` and read `serviceEndpoint`. That is the PDS base URL.

### Step 3 — fetch records from the PDS

Use the resolved PDS URL for all XRPC calls:
```
GET {pdsUrl}/xrpc/com.atproto.repo.getRecord?repo={did}&collection=...&rkey=...
```

### Implementation in `@skyscribe-sdk/core`

```
packages/core/src/
  types.ts          — StandardPublication, StandardDocument, Category, DocumentRef, DocumentContributor (exported), plus the deprecated 4.x aliases
  record.ts         — toPublication(), toDocument() (internal) — the one place raw records become SDK shapes (record field names → ADR 0005 names)
  pdsRecords.ts     — openRepo() (internal) — the record reader: every getRecord / listRecords goes through it, and it decides what a failed read means
  resolve.ts        — resolveIdentifier() (internal), resolvePds() (exported: block-content callers need the PDS address)
  fetch.ts          — fetchPublication(), fetchDocument(), fetchDocumentBySlug(), fetchDocumentPage(), resolvePublicationUri() (exported)
  list.ts           — listPublications(), listDocuments() (exported) — com.atproto.repo.listRecords with cursor pagination
  utils.ts          — toSlug(), slugFromUri(), flattenDocuments() (exported)
  head.ts           — documentHead(), publicationHead() (exported) — the page head as plain values; every meta helper (core, next, nuxt) only renames it, so head rules go here
  urls.ts           — buildCanonicalUrl(), buildPublicationUrl() (exported)
  meta.ts           — the page head as tag descriptors, JSON-LD, site.standard link tags (exported)
  feed.ts           — generateFeed() (exported) — RSS 2.0, hand-rolled XML
  sitemap.ts        — getSitemapEntries() (exported) — returns SitemapEntry[] for merging into framework sitemap generators
  errors.ts         — NotFoundError, PdsFetchError, PdsUnreachableError (exported) — see "Typed errors and retry" below
  retry.ts          — withRetry() (exported) — generic, opt-in retry-with-backoff wrapper
  http.ts           — pdsFetch() (exported) — every fetch() call site in this package goes through it; block-content uses it too, with the caller's own fetch if given
  embeds.ts         — renderEmbeds(), hasEmbedPlayer(), the browser listeners (exported) — reads an Embed's stored HTML
  embedData.ts      — embedHtml(), readEmbed(), guessEmbedKind() (exported) — writes that HTML; it must stay exactly what skyscribe.app stores
  embedConversion.ts — mediaEmbed(), linkCardEmbed(), blueskyPostUris() (exported) — another app's media as Embeds (ADR 0007)
  analytics.ts      — loadSiteAnalytics(), siteAnalyticsScriptTag(), siteAnalyticsScript() (exported) — the Site Analytics beacon; owns the shared Cloudflare token (skyscribe-app ADR 0086)
  index.ts          — re-exports everything public
```

`resolvePds(did)` caches results (a `TtlCache`: an hour, at most 1,000 DIDs; ADR 0006) so repeated calls don't re-fetch the DID document, and a PDS that moves is picked up within the hour. It refuses a DID document whose `id` isn't the DID, a PDS endpoint that isn't `https` on a public hostname with no port, and a `did:web` that isn't a plain hostname. `pdsFetch` follows no redirects (except with `followRedirects`, for body files, each checked by `hostname.ts`; ADR 0007), stops after 10 s and refuses bodies over 5 MB; listings stop at 50 pages (ADR 0006).

`resolveIdentifier(handleOrDid)` → DID (already correct in the original, just moves here).

`fetchPublication(author, publicationUrl)` and `fetchDocument(author, rkey)` call `resolveIdentifier` then `resolvePds` then the XRPC endpoint. Both are cancellable via an `AbortSignal` passed as an optional last argument.

### Typed errors and retry

Every fetch function throws one of three typed errors (all exported from `@skyscribe-sdk/core`), never a raw `Error`:

- **`NotFoundError`** — the fetch succeeded, the record genuinely doesn't exist (bad slug, deleted record, or a Publication another app wrote). Retrying won't help. A PDS says so with a 400 and `RecordNotFound`, not a 404. An unresolvable **handle** is a `PdsFetchError` on purpose: Bluesky gives the same answer when a handle's DNS is briefly down, and a 404 would drop a whole site's pages.
- **`PdsFetchError`** — the PDS responded, but with a non-ok HTTP status. The service is up, this operation failed. Safe to retry.
- **`PdsUnreachableError`** (extends `PdsFetchError`) — the request never got a response at all (DNS failure, connection refused, timeout — `fetch()` itself rejected). Safe to retry, but suggests a broader outage rather than a one-off blip.

**Every internal `fetch()` call must go through `http.ts`'s `pdsFetch()` wrapper**, not the global `fetch()` directly — that's what produces the `PdsUnreachableError` vs. `PdsFetchError` split (it catches a rejected `fetch()` and reclassifies it, while a resolved-but-non-ok `Response` is left for the caller's own `!res.ok` check to turn into `PdsFetchError`). A new fetch function that calls raw `fetch()` will silently leak unclassified errors on connection failure — this was a real bug fixed retroactively across `fetch.ts`, `resolve.ts`, `list.ts`, and `profile.ts`.

`withRetry(fn, options)` (`retry.ts`) is a generic, opt-in retry-with-backoff wrapper — default 5 attempts, exponential backoff (`[300, 600, 1200, 2400]`ms). It never retries `NotFoundError` or an aborted signal; everything else is retried, including plain `Error`s from callers that haven't adopted the typed errors. **Not called automatically by any fetch function** — consumers call it themselves. This matters for callers like `@skyscribe-sdk/next`'s build-time `generateStaticParams`, where failing fast is usually preferable to eating several seconds of backoff during a build.

Consumer-facing usage pattern (attempt once synchronously, stream retries behind a `Suspense` boundary on failure) is documented in `scribe-atp-docs`'s "Errors and retries" guide, and implemented independently in `norobots`, `perpetual-summer-ltd`, `anthonycregan.co.uk-2025` (2-way: not-found vs. everything else), and `scribe-atp-reader` (3-way: also distinguishes `PdsUnreachableError`, since Reader visitors can trigger it more meaningfully than a fixed-author site would).

## Other accounts' content (ADR 0006)

The SDK never sanitises HTML. `ScribeContent`'s `sanitize` prop runs the consumer's sanitiser **after** `renderEmbeds`: never document "sanitise, then render", because the regex rewrite can undo a sanitiser. JSON-LD written into a `<script>` goes through `serializeJsonLd`, never `JSON.stringify`. The docs page `guides/other-accounts.mdx` holds the DOMPurify recipe, and `packages/react/src/sanitizeRecipe.test.tsx` runs it as printed: change them together.

A record's `scribe.canonicalUrl` is used only if it's an `https` URL, on any host (imports keep their original as canonical): `httpsUrlOrUndefined` in `utils.ts`, used by `toDocument` and `buildCanonicalUrl`.

## `@skyscribe-sdk/block-content` (ADR 0007)

```
packages/block-content/src/
  load.ts        — loadBlockContent() (exported) — fetches a body kept in a separate file
  convert.ts     — blockContentToHtml() (exported) — synchronous, no requests, never throws on a body's contents
  formats.ts     — which $type is which format, and where its blocks are
  context.ts     — what the converters share: change codes, footnotes, images, nesting and output limits
  leaflet.ts, pckt.ts, offprint.ts — one converter each
  richText.ts    — plaintext plus byte-range facets → inline HTML
  limits.ts      — the fixed limits, with the largest real values they were set from
```

- The `changes` codes, `reason`s and option names are public API (reviewed 2026-12-25). `docs.test.ts` fails until a new one is in `api/block-content.mdx` and the README, and it runs the examples in `guides/block-content.mdx` and the README as printed: change them together.
- Its core range is `^` the version it needs. Changesets raises it when both are in one release. If block-content starts using something from an earlier core release, raise it by hand.
- Test at the two public functions only. Limits are fixed, not options.

## Names (ADR 0005)

The public API uses the site.standard terms: `StandardPublication`, `StandardDocument`, `Category`, `DocumentRef`; `fetchPublication`, `fetchDocument`, `usePublication`, etc. The records keep their own field names (`scribe.groups`, `articles`, `splashImageUrl`); only `record.ts` maps between them. "Scribe" in a name (`ScribeContent`, `useScribePublication`) means "understands the Scribe extension". The 4.x names (`Site`, `Article`, `fetchSite`, `useSite`, …) are `@deprecated` aliases until the next major, and keep their old result keys (`site`, `article`, `uri`) and route params (`articleSlug`, `groupSlug`). New code never uses them. Deprecated adapter wrappers live in each package's `deprecated.ts` (nuxt: in `composables/`, so they stay auto-imported).

## Fetching a Document: slug vs. rkey

Document rkeys are opaque TIDs, so **slug-based helpers are the default for Document pages**: `fetchDocumentBySlug` (core), `useDocumentBySlug` (react), `useScribeDocumentBySlug` (vue, nuxt), `injectDocumentBySlug` / `ScribeService.getDocumentBySlug` (angular), `createDocumentRouteLoader` (react-router-framework, reads `params.documentSlug`). They look the slug up in the Publication record and return the `StandardDocument`, whose `uri` is its AT URI. `fetchDocument` / `useDocument` / `useScribeDocument` / `injectDocument` / `getDocument` take the **rkey**. When fetching from a `DocumentRef`, take the account from `ref.uri` as well as the rkey, because a Collaborator's Document lives in their own repo. When slugs collide, `findDocumentRef` picks the Publication owner's Document over a Collaborator's, and `category` limits the search to one Category (ADR 0006). `fetchDocumentPage` is the read behind a `/<category>/<slug>` page: found (with its Publication) or moved to another Category. It never reports the requested address as `moved`, so a deleted Document that's still listed is a 404, not a redirect loop.

## site.standard link tags

`generatePublicationMeta` / `generateDocumentMeta` (and every adapter built on them) emit `<link rel="site.standard.publication">` and, on Documents, `<link rel="site.standard.document">`; `standardSiteLinks()` returns just those. Bluesky needs them server-rendered for its Standard.site link card. skyscribe-site emits the same tags through its own `siteMeta.ts`.

## `@skyscribe-sdk/react` — hooks

```
packages/react/src/
  usePublication.ts    — usePublication(author, publicationUrl) → { publication, loading, error }
  useDocument.ts       — useDocument(author, rkey) → { document, loading, error }
  useDocumentBySlug.ts — useDocumentBySlug(author, publicationUrl, documentSlug) → { document, loading, error }
  deprecated.ts        — useSite / useArticle / useArticleBySlug (old result keys)
  SiteAnalytics.tsx — <SiteAnalytics /> — adds the beacon in an effect (React doesn't run client-created <script>s), renders nothing
  index.ts          — re-exports hooks and all types from core
```

Hooks are thin wrappers — all fetch logic lives in `@skyscribe-sdk/core`. Each hook:
- Creates an `AbortController` in `useEffect`
- Passes `controller.signal` to the core fetch function
- Returns `() => controller.abort()` as cleanup
- Sets `{ loading: true }` on mount and on parameter change
- Catches errors into the `error` state

Re-export all types from `@skyscribe-sdk/core` so consumers only need to import one package.

## `@skyscribe-sdk/react-router-framework` — loader factories

```
packages/react-router-framework/src/
  loaders.ts        — createPublicationLoader(), createDocumentRouteLoader(), createWellKnownLoader() (+ deprecated createSiteLoader, createArticleRouteLoader)
  meta.ts           — publicationMeta(), documentMeta(), standardSiteLinks()
  index.ts          — re-exports loaders and all types from core
```

Factories return a loader function compatible with React Router v7/v8 framework mode. Each factory:
- Accepts `author` and `publicationUrl` (and optionally the slug param name) at configuration time
- Returns a loader that extracts `request.signal` and passes it to the core fetch function

## `@skyscribe-sdk/angular` — service and injection functions

```
packages/angular/src/
  scribe.service.ts     — ScribeService (@Injectable providedIn: 'root') — Observable API
  inject-publication.ts — injectPublication() — Signals API
  inject-document.ts    — injectDocument() — Signals API
  inject-document-by-slug.ts — injectDocumentBySlug() — Signals API
  inject-fetch.ts       — injectFetch() (internal) — the shared signal/abort plumbing
  deprecated.ts         — injectSite / injectArticle / injectArticleBySlug
  index.ts              — re-exports everything public
```

Ships two APIs. `ScribeService` returns cold Observables; the fetch is cancelled on unsubscribe. `injectPublication`/`injectDocument` return readonly signals and abort on `DestroyRef.onDestroy`. Requires `experimentalDecorators: true` and `useDefineForClassFields: false` in tsconfig.

## `@skyscribe-sdk/next` — Next.js App Router adapter

```
packages/next/src/
  create-scribe-site.ts — createScribePublication(author, publicationUrl) factory (+ deprecated createScribeSite)
  index.ts              — re-exports factory and all types from core
```

`createScribePublication` returns an object of async functions assigned directly to Next.js named exports:
- `generateCategoryParams`, `generateDocumentParams`, `generateCategoryDocumentParams` — for `generateStaticParams` (params `{ categorySlug, documentSlug }`)
- `generatePublicationMetadata`, `generateCategoryMetadata`, `generateDocumentMetadata` — for `generateMetadata`

Metadata is opinionated (complete OpenGraph by default). Uses `DocumentRef` snapshots from the Publication record — no per-Document fetch at build time, except `generateDocumentMetadata`, which reads the Document's SEO Settings. ISR is handled by Next.js route segment config (`export const revalidate`), not by the SDK.

## `@skyscribe-sdk/vue` — Vue 3 composables

```
packages/vue/src/
  useScribePublication.ts    — useScribePublication(author, publicationUrl) → { publication, loading, error } (Refs)
  useScribeDocument.ts       — useScribeDocument(author, rkey) → { document, loading, error } (Refs)
  useScribeDocumentBySlug.ts — useScribeDocumentBySlug(author, publicationUrl, documentSlug) → { document, loading, error } (Refs)
  deprecated.ts              — useScribeSite / useScribeArticle / useScribeArticleBySlug
  SiteAnalytics.ts    — <SiteAnalytics /> component — adds the beacon on mount, renders nothing
  index.ts            — re-exports composables and all types from core
```

Composables use `onUnmounted` for `AbortController` cleanup. Named with `Scribe` prefix (`useScribePublication` not `usePublication`) to avoid collision in Nuxt's auto-import context.

## `@skyscribe-sdk/nuxt` — Nuxt 3 and 4 module

```
packages/nuxt/src/
  module.ts                        — defineNuxtModule, registers auto-imports
  composables/useScribePublication.ts    — wraps fetchPublication with useAsyncData
  composables/useScribeDocument.ts       — wraps fetchDocument with useAsyncData
  composables/useScribeDocumentBySlug.ts — wraps fetchDocumentBySlug with useAsyncData (slug from the URL)
  composables/useScribeSite.ts etc.      — the deprecated 1.x composables, kept here so they stay auto-imported
  composables/useSiteAnalytics.ts  — puts the Site Analytics beacon in the head via useHead (server-rendered)
  index.ts                         — re-exports module and all types from core
```

Full Nuxt module — registered in `nuxt.config.ts` as `modules: ['@skyscribe-sdk/nuxt']`. Auto-imports everything in `src/composables/` globally. **Packaging:** `module.ts` points `addImportsDir` at `./composables` next to the built entry, so `tsup.config.ts` builds each composable into `dist/composables/` (ESM only; a CJS copy would register each twice). Before 1.3.0 only `src/index.ts` was built and no composables shipped at all. A new composable needs no config change (the tsup config reads the folder), but check `npm pack --dry-run` lists it. Returns Nuxt conventions (`data`, `pending`, `error`). Accepts optional `useAsyncData` options as third argument. Calls `fetchPublication`/`fetchDocument` from core directly (not the vue composables) to let `useAsyncData` own the SSR lifecycle.

## Scribe CMS and the old packages

Scribe CMS and Scribe Reader still use the deprecated `@scribe-atp/*` packages (4.x-era names) and are being retired (ADR 0003); nothing in this repo needs to stay compatible with them.

## Build setup (per package)

`tsup.config.ts`:
```ts
import { defineConfig } from "tsup";
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  external: ["peer-dep-name"], // list peer deps here
});
```

`package.json` exports map:
```json
{
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js",
      "require": "./dist/index.cjs"
    }
  },
  "main": "./dist/index.cjs",
  "module": "./dist/index.js",
  "types": "./dist/index.d.ts"
}
```

## Testing

Tests live alongside source in each package (`src/fetch.test.ts`, etc.).

**Core tests** — mock `fetch` globally with `vi.stubGlobal("fetch", ...)` and assert the correct URLs are constructed for each DID type. Test the PDS resolution cache (call `resolvePds` twice with the same DID, verify only one fetch).

**React hook tests** — use `@testing-library/react`'s `renderHook`. Mock the core fetch functions with `vi.mock("@skyscribe-sdk/core")` to isolate hook logic from network behaviour.

**Vue composable tests** — use `@vue/test-utils` `mount` with a minimal wrapper component. Mock `@skyscribe-sdk/core` with `vi.mock`. Test: loading state, data on resolve, error on reject, abort on unmount.

**Angular tests** — require `zone.js` and `TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting())` in `test-setup.ts`. Use `TestBed.runInInjectionContext()` to test injection functions. `tsconfig.check.json` requires `experimentalDecorators: true` and `useDefineForClassFields: false`.

**Nuxt composable tests** — mock both `@skyscribe-sdk/core` and `#app` with `vi.mock`. The `#app` alias is a Vitest alias to the nuxt package's `dist/app/index.js`, wherever npm put it (`vitest.config.ts` resolves it; Nuxt 4 is hoisted to the root). Use `(mockUseAsyncData as any).mockImplementation(...)` to avoid fighting nuxt's complex overload types in tests.

## Key commands

```bash
npm install              # install all workspace deps
npm run build            # build all packages (tsup)
npm run test             # run all tests (vitest)
npm run typecheck        # tsc --noEmit across all packages
npm -w packages/core run build   # build a single package
```

## Publishing

Packages publish to npm under `@skyscribe-sdk/` through **npm staged publishing** (ADR 0003). Versions are independent (each package has its own semver). `NPM_TOKEN` is a stage-only granular token: CI can upload a version, but it only goes live once a maintainer approves it with 2FA. **Never call `npm publish` or `npx changeset publish` in CI.** The token is refused with `E_STAGE_REQUIRED`.

**Workflow:**
1. Create a changeset: `npx changeset` — select affected packages and bump type
2. Run `npx changeset version` — updates `package.json` versions and `CHANGELOG.md` files
3. Commit the version bump: `chore: version packages — <package>@<version>`
4. Merge to main and trigger the manual `publish` job in CI. It runs `scripts/stage-publish.sh`, which runs `npm stage publish` in each package whose version isn't on npm yet.
5. Approve each stage locally (npm CLI 11.15+): `npm login`, `npm stage list`, then `npm stage approve <stage-id> --otp=<code>`

New packages (never published) do not need a changeset: the script stages any version that isn't on npm yet.

Granular write tokens last 90 days at most (the current one expires 2027-01-03). A sudden E401/E403 from the publish job usually means the token has expired.

## Docs app (`apps/docs`, sdk.skyscribe.app)

A private workspace (ADR 0003): React Router, fully prerendered (`ssr: false`), served by an assets-only Cloudflare Worker. Its look is copied from skyscribe-app (styles, shell, Omnibar matcher); each copied file says where it came from.

- **Pages:** `app/docs/nav.ts` is the single list (side menu, sidebar, prev/next, prerender list, sitemap, search index). Content is `app/content/<slug>.mdx`. URLs are permanent; two older URL schemes redirect into them.
- **Commands:** `npm run docs:dev`, `npm run docs:build` (pre: search index; post: `scripts/postbuild.ts`), `npm run check-links -w apps/docs`. Preview the real Cloudflare behaviour with `npm run preview -w apps/docs` (`wrangler dev`). `vite preview` serves the root index.html for every path, which looks like a hydration bug but isn't one.
- **Search:** `scripts/build-search-index.ts` → `public/search-index.json` (generated, gitignored): titles, h2/h3 headings, and API names from inline code.
- **CSP:** a per-page `<meta>` with hashes of that page's inline scripts, added by `postbuild.ts`. Never add an inline `<script>` that differs between build and runtime. `frame-ancestors` and other headers live in `public/_headers`.
- **One Vite:** Vite 8 since 2026-12-10 (Nuxt 4 and vitest 4 need it). The workspace hoists one copy, and `@react-router/dev` must use the same one as the docs' config, or `vite.config.ts` fails to typecheck.
- **Deploy:** the manual `docs:deploy` CI job on `main` (needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`). It's separate from `publish`, so docs for a new API can wait until the package is on npm.
- **Docs rule:** an API change and its docs go in the same MR.

## Branch protection

`main` is a protected branch. All changes require a feature branch and MR. No direct pushes to main.

## Branding context

- **SkyScribe** (`skyscribe.app`) — the authoring app and site builder (`skyscribe-app` repo)
- **SkyScribe SDK** — this repo; the developer toolkit for building an SDK-driven website. npm org `@skyscribe-sdk` (`@skyscribe` was taken by an unrelated npm user). Docs at `sdk.skyscribe.app`, whose footer links the logos, colours and badges at `skyscribe.app/brand`.
- **Scribe ATP** — the original umbrella project, being folded into SkyScribe (ADR 0003). Its packages (`@scribe-atp/*`) get deprecated once the new docs site is live.
- **Scribe CMS** (`scribe-cms.app`) — the original authoring tool (separate repo). Stays on `@scribe-atp/*` until it's retired.

See `scribe-cms.app`'s CLAUDE.md for the full Scribe CMS architecture, AT Protocol collection schemas, and OAuth patterns.
