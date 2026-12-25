# ADR 0006 — Content from other accounts

**Status:** Accepted
**Date:** 2026-11-30

The SDK reads records that other accounts control: a Collaborator's Document listed in a Publication, or any account a third-party consumer chooses to show. The SDK security audit (2026-11-30, run 1) found three places where the SDK trusted that content more than it should. This ADR records how the SDK now treats it.

## 1. The consumer's sanitiser runs last, and the SDK ships none

`renderEmbeds` rewrites `<figure data-embed>` with regular expressions. Run after a sanitiser, it can find a `<figure>` inside text the sanitiser left inert (an attribute value, a duplicate attribute, an end-tag attribute) and turn it into live markup. Encoding `<` and `>` in attribute values does not stop every shape.

- `ScribeContent` takes an optional `sanitize: (html) => string` and runs it **after** `renderEmbeds`, just before the HTML is inserted. There is no default: a site that shows only its own account's Documents doesn't need one (skyscribe-app sanitises when the author saves).
- The docs tell consumers that show other accounts' Documents to pass their sanitiser to `ScribeContent` (or call `sanitize(renderEmbeds(html))`), and give a DOMPurify configuration that keeps Embed iframes only from `EMBED_FRAME_HOSTS`. The docs never say "sanitise, then render".
- `renderEmbeds` scans linearly. The old regex took quadratic time on many unclosed `<figure` tags.

Rejected: a hand-written tag-aware scanner (an HTML tokenizer of our own is the kind of code that caused this), and parse5 in core (core's first runtime dependency, shipped to every consumer's browser bundle, because `ScribeContent` renders on the client too). Shipping DOMPurify options as an export was also rejected: it would tie core to one sanitiser's configuration shape and versions.

## 2. The Publication owner's Documents win a URL

A Publication's Categories may list Documents in a Collaborator's repo, which the Collaborator can change at any time. `fetchDocumentBySlug` takes an optional `category`; when given, only that Category is searched. Among matches, a Document in the author's own repo wins over a Collaborator's, and a slug match beats an rkey match. The React Router and Next loaders pass the Category from the route.

The SDK still does not require a listed Document to name the Publication in its `site` field, nor check that a listing's record URIs belong to the account listed. A fixed-author site trusts its own author's refs. Consumers showing arbitrary accounts are told so in the docs.

## 3. PDS endpoints and fetches are bounded

A DID document controls where the consumer's server sends requests.

- The DID document's `id` must equal the DID asked for.
- The `#atproto_pds` endpoint must be `https:` with no userinfo, query or fragment, on a hostname that is not an IP literal, `localhost`, or under `.local`, `.internal` or `.localhost`.
- A `did:web` must be a plain hostname under the same rules: no port, no path. This drops `did:web:localhost%3A2583`-style test identities. Real PDSes don't use ports, and accepting them would let a DID point the consumer at internal ports.
- `pdsFetch` refuses redirects (except for a Document's body file, where each one is checked: ADR 0007), stops after 10 s (combined with the caller's signal), and refuses bodies over 5 MB.
- Listing stops after 50 pages or a repeated cursor, and throws rather than returning a silently partial list.

The SDK cannot see DNS: a public hostname that resolves to a private address is the host's to block (for example Cloudflare's `global_fetch_strictly_public`, or egress rules on a server). The docs say so.

The limits are fixed defaults, not options, until a consumer needs one.
