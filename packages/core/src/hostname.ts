// A hostname another account may send the consumer's server to (ADR 0006):
// a dotted name, not an IP literal, not localhost and not a local-only
// suffix. The SDK can't see where a name resolves; blocking private
// addresses at the DNS level is the host's job.
export function isPublicHostname(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) return false;
  if (/^\d+(\.\d+){3}$/.test(name)) return false;
  return !/(^|\.)(localhost|local|internal)$/.test(name);
}

/** An https URL on a public hostname, with no port or credentials. */
export function isPublicHttpsUrl(url: URL): boolean {
  return url.protocol === "https:" && !url.username && !url.password && !url.port && isPublicHostname(url.hostname);
}
