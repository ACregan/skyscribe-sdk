# @skyscribe-sdk/block-content

## 0.1.0

### Minor Changes

- First release. Turns Leaflet, pckt and Offprint articles into HTML (ADR 0007).

  - `loadBlockContent` fetches a body kept in a separate file on the author's PDS, and returns any other body unchanged.
  - `blockContentToHtml` converts a body, and says which images it used and what it simplified or left out. It makes no requests, and never throws because of what the body holds.

  It doesn't sanitise: for other accounts' Documents, sanitise last, after `renderEmbeds`. Options may change before 1.0, and the exact HTML may improve in any release.
