/**
 * Memóriabeli Billingo API v3 szimuláció tesztekhez és lokális futáshoz (`fetch`-kompatibilis), élő hívás nélkül.
 * A `vendor_id` egyediségét (duplikált `POST /documents` → 422) és a `GET /documents/vendor/{vendor_id}`
 * 404-es válaszát ADR-0015 feltételezésként modellezi; az élő viselkedést a KG-83 sandbox ellenőrzi.
 */

export type FakeBillingoRoute =
  "POST /partners" | "POST /documents" | "GET /documents/vendor" | "GET /documents/public-url";

export type FakeBillingoFault =
  /** Nincs hiba ennél a hívásnál (a sorban későbbi hibák előtt). */
  | { kind: "none" }
  /** A kérés nem jut el a szerverig (`ECONNREFUSED`): biztosan nem dolgozta fel. */
  | { kind: "connect" }
  /** Hálózati hiba válasz nélkül, feldolgozás nélkül (a kliens számára kétértelmű, pl. időtúllépés). */
  | { kind: "network" }
  /** A szerver feldolgozza a kérést, de a válasz elvész (időtúllépés küldés után). */
  | { kind: "network-after-commit" }
  /** HTTP hibaválasz; `commit: true` esetén a szerver előtte feldolgozza a kérést. */
  | { kind: "status"; status: number; commit?: boolean };

type StoredDocument = {
  id: number;
  invoiceNumber: string;
  body: Record<string, unknown>;
  cancelled?: boolean;
};

/** `settings.round: none` mellett a bruttó végösszeg a bruttó tételek összege. */
function grossTotalOf(body: Record<string, unknown>): number {
  const items = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
  return items.reduce((sum, item) => sum + Number(item.unit_price) * Number(item.quantity), 0);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function createFakeBillingoServer(options: { apiKey?: string } = {}) {
  const apiKey = options.apiKey ?? "test-billingo-key";
  const documents: StoredDocument[] = [];
  const partners: Array<{ id: number; body: Record<string, unknown> }> = [];
  const calls: FakeBillingoRoute[] = [];
  const faults = new Map<FakeBillingoRoute, FakeBillingoFault[]>();
  let nextDocumentId = 9001;
  let nextPartnerId = 501;
  /** Végösszeg-eltérés szimulálása (pl. eltérő Billingo-kerekítés). */
  let grossTotalAdjustment = 0;

  function failNext(route: FakeBillingoRoute, ...queue: FakeBillingoFault[]): void {
    faults.set(route, [...(faults.get(route) ?? []), ...queue]);
  }

  function documentJson(doc: StoredDocument) {
    return {
      id: doc.id,
      invoice_number: doc.invoiceNumber,
      type: "invoice",
      cancelled: doc.cancelled ?? false,
      gross_total: grossTotalOf(doc.body) + grossTotalAdjustment,
      block_id: doc.body.block_id,
      currency: doc.body.currency,
    };
  }

  function handle(route: FakeBillingoRoute, url: URL, body: unknown): Response {
    switch (route) {
      case "POST /partners": {
        const partner = { id: nextPartnerId++, body: body as Record<string, unknown> };
        partners.push(partner);
        return json({ id: partner.id, ...partner.body }, 201);
      }
      case "POST /documents": {
        const insert = body as Record<string, unknown>;
        if (documents.some((doc) => doc.body.vendor_id === insert.vendor_id)) {
          return json(
            {
              message: "The given data was invalid.",
              errors: [{ field: "vendor_id", message: "The vendor id has already been taken." }],
            },
            422,
          );
        }
        const doc: StoredDocument = {
          id: nextDocumentId++,
          invoiceNumber: `KG-2026-${String(documents.length + 1).padStart(6, "0")}`,
          body: insert,
        };
        documents.push(doc);
        return json(documentJson(doc), 201);
      }
      case "GET /documents/vendor": {
        const vendorId = decodeURIComponent(url.pathname.split("/").pop() ?? "");
        const doc = documents.find((item) => item.body.vendor_id === vendorId);
        return doc ? json(documentJson(doc)) : json({ error: { message: "Not found." } }, 404);
      }
      case "GET /documents/public-url": {
        const id = Number(url.pathname.split("/").at(-2));
        return documents.some((doc) => doc.id === id)
          ? json({ public_url: `https://app.billingo.test/document-access/${id}` })
          : json({ error: { message: "Not found." } }, 404);
      }
    }
  }

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    if (headers.get("X-API-KEY") !== apiKey) {
      return json({ error: { message: "Unauthorized" } }, 401);
    }

    let route: FakeBillingoRoute;
    if (method === "POST" && url.pathname.endsWith("/partners")) route = "POST /partners";
    else if (method === "POST" && url.pathname.endsWith("/documents")) route = "POST /documents";
    else if (method === "GET" && url.pathname.includes("/documents/vendor/")) {
      route = "GET /documents/vendor";
    } else if (method === "GET" && url.pathname.endsWith("/public-url")) {
      route = "GET /documents/public-url";
    } else {
      return json({ error: { message: "Not found." } }, 404);
    }
    calls.push(route);

    const fault = faults.get(route)?.shift() ?? { kind: "none" };
    if (fault.kind === "connect") {
      throw new TypeError("fetch failed", {
        cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
      });
    }
    if (fault.kind === "network") {
      throw new TypeError("fetch failed");
    }
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    if (fault.kind === "status" && !fault.commit) {
      return json({ error: { message: "Fake error" } }, fault.status);
    }
    const response = handle(route, url, body);
    if (fault.kind === "network-after-commit") {
      throw new TypeError("fetch failed");
    }
    if (fault.kind === "status") {
      return json({ error: { message: "Fake error" } }, fault.status);
    }
    return response;
  };

  return {
    apiKey,
    fetch: fetchImpl,
    documents,
    partners,
    calls,
    failNext,
    setGrossTotalAdjustment(value: number) {
      grossTotalAdjustment = value;
    },
    count: (route: FakeBillingoRoute) => calls.filter((call) => call === route).length,
  };
}

export type FakeBillingoServer = ReturnType<typeof createFakeBillingoServer>;
