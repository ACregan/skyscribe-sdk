# @skyscribe-sdk/block-content

## 1.0.0

### Major Changes

- Stable. The functions, options and codes won't change without a new major version. The exact HTML may still improve in any release.

  - **Changed:** two `reason` codes match the style of the `changes` codes: `"not-loaded"` is now `"notLoaded"`, and `"too-large"` is now `"tooLarge"`. If you compare against the old ones, rename them:

    ```diff
    - if (result.reason === "not-loaded")
    + if (result.reason === "notLoaded")
    ```

  - **Fixed:** with `rawHtml` on, an article whose only content is an `<input>` the author typed, such as a checkbox, is no longer `"empty"`.

## 0.1.0

### Minor Changes

- First release. Turns Leaflet, pckt and Offprint articles into HTML (ADR 0007).

  - `loadBlockContent` fetches a body kept in a separate file on the author's PDS, and returns any other body unchanged.
  - `blockContentToHtml` converts a body, and says which images it used and what it simplified or left out. It makes no requests, and never throws because of what the body holds.

  It doesn't sanitise: for other accounts' Documents, sanitise last, after `renderEmbeds`. Options may change before 1.0, and the exact HTML may improve in any release.
