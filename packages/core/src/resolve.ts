import { PdsFetchError } from "./errors.js";
import { pdsFetch } from "./http.js";
import { TtlCache } from "./ttlCache.js";

// An hour, then resolved again (a PDS can move); at most 1,000 of each.
const handleCache = new TtlCache<string>(60 * 60_000, 1000);
const pdsCache = new TtlCache<string>(60 * 60_000, 1000);

export function _clearCaches(): void {
  handleCache.clear();
  pdsCache.clear();
}

export async function resolveIdentifier(
  handleOrDid: string,
  signal?: AbortSignal
): Promise<string> {
  if (handleOrDid.startsWith("did:")) return handleOrDid;
  const cached = handleCache.get(handleOrDid);
  if (cached) return cached;

  const url = `https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handleOrDid)}`;
  const res = await pdsFetch(url, { signal });
  if (!res.ok) throw new PdsFetchError(`Failed to resolve handle: ${res.statusText}`);
  const data = (await res.json()) as { did: string };
  handleCache.set(handleOrDid, data.did);
  return data.did;
}

// A hostname a DID may send the consumer's server to (ADR 0006): a dotted
// name, not an IP literal, not localhost and not a local-only suffix. The
// SDK can't see where a name resolves; blocking private addresses at the
// DNS level is the host's job.
function isPublicHostname(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) return false;
  if (/^\d+(\.\d+){3}$/.test(name)) return false;
  return !/(^|\.)(localhost|local|internal)$/.test(name);
}

// The #atproto_pds endpoint, if it's an https URL on a public hostname
// with no port, credentials, query or fragment; null otherwise.
function validPdsEndpoint(endpoint: unknown): string | null {
  if (typeof endpoint !== "string") return null;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) return null;
  if (!isPublicHostname(url.hostname)) return null;
  return url.href.replace(/\/$/, "");
}

export async function resolvePds(
  did: string,
  signal?: AbortSignal
): Promise<string> {
  const cached = pdsCache.get(did);
  if (cached) return cached;

  let didDocUrl: string;
  if (did.startsWith("did:plc:")) {
    didDocUrl = `https://plc.directory/${encodeURIComponent(did)}`;
  } else if (did.startsWith("did:web:")) {
    // A plain hostname only: no port (%3A) and no path (ADR 0006).
    const domain = did.slice("did:web:".length);
    if (!isPublicHostname(domain)) throw new PdsFetchError(`Unsupported did:web host: ${did}`);
    didDocUrl = `https://${domain}/.well-known/did.json`;
  } else {
    throw new Error(`Unsupported DID method: ${did}`);
  }

  const res = await pdsFetch(didDocUrl, { signal });
  if (!res.ok) throw new PdsFetchError(`Failed to fetch DID document: ${res.statusText}`);

  const doc = (await res.json()) as {
    id?: unknown;
    service?: Array<{ id: string; serviceEndpoint: unknown }>;
  };
  if (doc.id !== did) throw new PdsFetchError(`DID document is for ${String(doc.id)}, not ${did}`);

  const pdsService = Array.isArray(doc.service) ? doc.service.find((s) => s?.id === "#atproto_pds") : undefined;
  if (!pdsService) throw new PdsFetchError(`No PDS service found in DID document for ${did}`);
  const endpoint = validPdsEndpoint(pdsService.serviceEndpoint);
  if (!endpoint) throw new PdsFetchError(`Unusable PDS endpoint in DID document for ${did}`);

  pdsCache.set(did, endpoint);
  return endpoint;
}
