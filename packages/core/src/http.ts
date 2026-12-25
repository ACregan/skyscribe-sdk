import { PdsFetchError, PdsUnreachableError } from "./errors.js";

/** How long one request may take, body included (ADR 0006). */
export const FETCH_TIMEOUT_MS = 10_000;
/** The largest response body read (ADR 0006). Real records are far smaller. */
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || (error as { code?: number }).code === 20)
  );
}

// The caller's signal (if any) and a timeout, whichever fires first.
function withTimeout(signal: AbortSignal | null | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

// Reads the body, refusing more than MAX_RESPONSE_BYTES, and returns it as
// a fresh Response so callers keep using res.ok, res.json() and so on.
async function capped(res: Response, url: string | URL): Promise<Response> {
  const declared = Number(res.headers?.get("content-length"));
  if (declared > MAX_RESPONSE_BYTES) {
    await res.body?.cancel().catch(() => {});
    throw new PdsFetchError(`Response too large: ${url}`);
  }
  // A test double without a stream: nothing to cap.
  if (!res.body) return res;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => {});
      throw new PdsFetchError(`Response too large: ${url}`);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const empty = res.status === 204 || res.status === 304;
  return new Response(empty ? null : body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

/**
 * Fetches from a PDS. A server that answers with an error status returns
 * its Response (check `res.ok`); one that never answers (DNS failure,
 * connection refused, timeout) throws PdsUnreachableError. An aborted
 * request is rethrown unchanged so existing AbortError handling keeps
 * working.
 *
 * Every request is bounded (ADR 0006): it follows no redirects (a public
 * PDS must not be able to bounce the request to an internal address), it
 * stops after FETCH_TIMEOUT_MS, and its body may not exceed
 * MAX_RESPONSE_BYTES, or it throws PdsFetchError.
 *
 * With `fetch`, that function makes the request, given only the address:
 * redirects, timeouts and cancelling are then its own business. The size
 * limit and the errors stay the same.
 */
export async function pdsFetch(
  url: string | URL,
  init?: RequestInit & { fetch?: (url: string) => Promise<Response> }
): Promise<Response> {
  const { fetch: own, ...rest } = init ?? {};
  try {
    const res = own
      ? await own(String(url))
      : await fetch(url, { ...rest, redirect: "error", signal: withTimeout(rest.signal) });
    return await capped(res, url);
  } catch (error) {
    if (isAbortError(error) || error instanceof PdsFetchError) throw error;
    throw new PdsUnreachableError(`Could not reach PDS: ${url}`, { cause: error });
  }
}
