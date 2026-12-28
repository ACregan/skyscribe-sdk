// Test double for the network: accounts and their records, answering the
// requests core makes with the status codes and error bodies real servers
// send (checked against a Bluesky PDS, 2026-12-28). Stub it over the global
// fetch and test through core's public functions: how many requests they
// make, and in what order, stays their own business.

interface FakeAccount {
  handle?: string;
  records: Record<string, Array<{ rkey: string; value: unknown }>>;
}

const PDS = "https://pds.example.com";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

export function fakePds(accounts: Record<string, FakeAccount>) {
  const requests: string[] = [];
  let failing: number | null = null;

  const answer = (url: URL): Response => {
    const param = (name: string) => url.searchParams.get(name) ?? "";
    if (url.hostname === "plc.directory") {
      const did = decodeURIComponent(url.pathname.slice(1));
      if (!accounts[did]) return json({ message: `DID not registered: ${did}` }, 404);
      return json({ id: did, service: [{ id: "#atproto_pds", serviceEndpoint: PDS }] });
    }
    if (url.pathname.endsWith("resolveHandle")) {
      const did = Object.keys(accounts).find((d) => accounts[d].handle === param("handle"));
      return did ? json({ did }) : json({ error: "InvalidRequest", message: "Unable to resolve handle" }, 400);
    }
    if (url.origin !== PDS) throw new TypeError(`fakePds: unexpected request to ${url}`);
    if (failing !== null) return json({ error: "InternalServerError" }, failing);

    const did = param("repo");
    const collection = param("collection");
    if (!accounts[did]) return json({ error: "InvalidRequest", message: `Could not find repo: ${did}` }, 400);
    const stored = accounts[did].records[collection] ?? [];
    const uriOf = (rkey: string) => `at://${did}/${collection}/${rkey}`;

    if (url.pathname.endsWith("getRecord")) {
      const found = stored.find((r) => r.rkey === param("rkey"));
      if (!found) return json({ error: "RecordNotFound", message: "Could not locate record" }, 400);
      return json({ uri: uriOf(found.rkey), value: found.value });
    }
    const start = Number(param("cursor") || 0);
    const end = start + Number(param("limit") || 50);
    return json({
      records: stored.slice(start, end).map(({ rkey, value }) => ({ uri: uriOf(rkey), value })),
      ...(end < stored.length ? { cursor: String(end) } : {}),
    });
  };

  return {
    fetch: async (input: string | URL) => {
      requests.push(String(input));
      return answer(new URL(input));
    },
    /** Every address asked for, in order. */
    requests,
    /** Make the PDS answer everything with this status (null: recover). */
    failWith(status: number | null) {
      failing = status;
    },
  };
}
