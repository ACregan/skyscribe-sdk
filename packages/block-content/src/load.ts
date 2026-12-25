import { PdsFetchError, pdsFetch } from "@skyscribe-sdk/core";
import { blocks, pdsBlobUrl, type Author } from "./blocks.js";
import { readBody } from "./formats.js";

export interface LoadBlockContentOptions extends Author {
  /** Makes the request instead of the SDK's own fetch, so your rules for
   * contacting other servers apply (redirects, timeouts, private
   * addresses). It must follow redirects: Bluesky's PDSes answer with one.
   * The 5 MB limit still applies too. */
  fetch?: (url: string) => Promise<Response>;
}

/**
 * Makes a Block Content body (a Document's `rawContent`) ready for
 * `blockContentToHtml`. Some long Documents keep their blocks in a separate
 * file on the author's PDS; this fetches it and returns the body with them
 * in it. A body that's already complete, or in a format this package
 * doesn't know, is returned unchanged, with no request.
 *
 * Throws core's `PdsFetchError` when the file can't be fetched, is over
 * 5 MB or isn't a list of blocks, and `PdsUnreachableError` when there's no
 * answer at all. It never returns part of a body.
 */
export async function loadBlockContent(body: unknown, options: LoadBlockContentOptions): Promise<unknown> {
  const read = readBody(body);
  if (!read?.file) return body;

  const url = pdsBlobUrl(options, read.file);
  const res = await pdsFetch(url, { fetch: options.fetch, followRedirects: true });
  if (!res.ok) throw new PdsFetchError(`Failed to fetch the Document's body: ${res.status} ${res.statusText}`);

  // Read as text whatever type it's served as: pckt's are text/plain.
  const loaded = parse(await res.text());
  if (!Array.isArray(loaded) || (loaded.length > 0 && blocks(loaded).length === 0)) {
    throw new PdsFetchError(`The Document's body file isn't a list of blocks: ${url}`);
  }
  // Without the file's name, so a file with no blocks reads as an empty
  // body and not as one still to load.
  const { [read.format.file]: _file, ...rest } = read.body;
  return { ...rest, [read.format.blocks]: loaded };
}

function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch (cause) {
    throw new PdsFetchError("The Document's body file isn't valid JSON", { cause });
  }
}
