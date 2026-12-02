import { http, HttpResponse } from "msw";

/** Csak tesztekhez: memóriában élő Woo REST v3 a feed-szinkron végpontjaira (MSW-handlerek). */

type FakeMeta = { id: number; key: string; value: unknown };

export type FakeWooProduct = {
  id: number;
  name: string;
  slug: string;
  type: string;
  status: string;
  sku: string;
  price: string;
  regular_price: string;
  sale_price: string;
  manage_stock: boolean;
  stock_quantity: number | null;
  stock_status: string;
  categories: Array<{ id: number; name: string; slug: string }>;
  attributes: Array<{ name: string; options: string[]; visible: boolean; variation: boolean }>;
  meta_data: FakeMeta[];
};

export type FakeWooCategory = { id: number; name: string; slug: string; parent: number };

type WriteBody = Partial<Omit<FakeWooProduct, "categories" | "meta_data">> & {
  id?: number;
  categories?: Array<{ id: number }>;
  meta_data?: Array<{ key: string; value: unknown }>;
};

export type FakeWooRestOptions = {
  baseUrl: string;
  categories?: FakeWooCategory[];
  products?: FakeWooProduct[];
  /** Ezekre a `_kg_supplier_sku` értékekre a batch tétel-szintű hibát ad (a többi tétel lefut). */
  failSkus?: string[];
  /** A válaszokból elhagyja az `_` előtagú meta mezőket (eltérő Woo/plugin-viselkedés szimulálása). */
  stripUnderscoreMeta?: boolean;
  /** Az n-edik (1-től számolt) batch-hívás írás nélkül 503-at ad. */
  failBatchOnCall?: number;
  /** Az n-edik batch-hívás az írást elvégzi, de a válasz elvész (hálózati hiba, mint egy időtúllépésnél). */
  dropResponseOnBatchCall?: number;
};

export type BatchRequestLog = { create: WriteBody[]; update: WriteBody[] };

function syncStockStatus(product: FakeWooProduct): void {
  if (product.manage_stock) {
    product.stock_status = (product.stock_quantity ?? 0) > 0 ? "instock" : "outofstock";
  }
}

function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function createFakeWooRest(options: FakeWooRestOptions) {
  const base = options.baseUrl.replace(/\/+$/, "");
  const categories = [...(options.categories ?? [])];
  const products: FakeWooProduct[] = structuredClone(options.products ?? []);
  const failSkus = new Set(options.failSkus ?? []);
  const batchRequests: BatchRequestLog[] = [];
  const authHeaders: string[] = [];
  const listQueries: URLSearchParams[] = [];
  let batchCalls = 0;
  let nextId = Math.max(1000, ...products.map((product) => product.id)) + 1;
  let nextMetaId = 1;
  let unavailable = false;

  function metaOf(body: WriteBody, key: string): unknown {
    return body.meta_data?.find((meta) => meta.key === key)?.value;
  }

  function applyWrite(product: FakeWooProduct, body: WriteBody): void {
    const { categories: categoryRefs, meta_data: meta, ...fields } = body;
    // Az azonosító nem írható felül.
    Object.assign(product, fields, { id: product.id });
    if (fields.regular_price !== undefined) product.price = fields.regular_price;
    if (categoryRefs) {
      product.categories = categoryRefs.map((ref) => {
        const category = categories.find((candidate) => candidate.id === ref.id)!;
        return { id: category.id, name: category.name, slug: category.slug };
      });
    }
    for (const entry of meta ?? []) {
      const existing = product.meta_data.find((candidate) => candidate.key === entry.key);
      if (existing) existing.value = entry.value;
      else product.meta_data.push({ id: nextMetaId++, key: entry.key, value: entry.value });
    }
    syncStockStatus(product);
  }

  function serialize(product: FakeWooProduct): FakeWooProduct {
    const copy = structuredClone(product);
    if (options.stripUnderscoreMeta) {
      copy.meta_data = copy.meta_data.filter((meta) => !meta.key.startsWith("_"));
    }
    return copy;
  }

  function itemError(id: number) {
    return {
      id,
      error: {
        code: "woocommerce_rest_invalid_product",
        message: "Szimulált tétel-hiba.",
        data: { status: 400 },
      },
    };
  }

  const handlers = [
    http.get(`${base}/wp-json/wc/v3/products/categories`, ({ request }) => {
      authHeaders.push(request.headers.get("authorization") ?? "");
      const url = new URL(request.url);
      const page = Number(url.searchParams.get("page") ?? "1");
      const perPage = Number(url.searchParams.get("per_page") ?? "10");
      return HttpResponse.json(categories.slice((page - 1) * perPage, page * perPage));
    }),
    http.get(`${base}/wp-json/wc/v3/products`, ({ request }) => {
      authHeaders.push(request.headers.get("authorization") ?? "");
      if (unavailable) return HttpResponse.json({ code: "down" }, { status: 503 });
      const url = new URL(request.url);
      const page = Number(url.searchParams.get("page") ?? "1");
      const perPage = Number(url.searchParams.get("per_page") ?? "10");
      listQueries.push(url.searchParams);
      const status = url.searchParams.get("status");
      const visible = status === "any" ? products : products.filter((p) => p.status === "publish");
      return HttpResponse.json(visible.slice((page - 1) * perPage, page * perPage).map(serialize));
    }),
    http.post(`${base}/wp-json/wc/v3/products/batch`, async ({ request }) => {
      authHeaders.push(request.headers.get("authorization") ?? "");
      if (unavailable) return HttpResponse.json({ code: "down" }, { status: 503 });
      batchCalls += 1;
      if (batchCalls === options.failBatchOnCall) {
        return HttpResponse.json({ code: "down" }, { status: 503 });
      }
      const body = (await request.json()) as { create?: WriteBody[]; update?: WriteBody[] };
      if ((body.create?.length ?? 0) + (body.update?.length ?? 0) > 100) {
        return HttpResponse.json(
          { code: "woocommerce_rest_request_entity_too_large", message: "Túl sok tétel." },
          { status: 413 },
        );
      }
      batchRequests.push({ create: body.create ?? [], update: body.update ?? [] });

      const created = (body.create ?? []).map((write) => {
        if (failSkus.has(String(metaOf(write, "_kg_supplier_sku")))) return itemError(0);
        const product: FakeWooProduct = {
          id: nextId++,
          name: write.name ?? "",
          slug: slugify(write.name ?? "termek"),
          type: write.type ?? "simple",
          status: write.status ?? "publish",
          sku: "",
          price: "",
          regular_price: "",
          sale_price: "",
          manage_stock: false,
          stock_quantity: null,
          stock_status: "instock",
          categories: [],
          attributes: [],
          meta_data: [],
        };
        applyWrite(product, write);
        products.push(product);
        return serialize(product);
      });

      const updated = (body.update ?? []).map((write) => {
        const product = products.find((candidate) => candidate.id === write.id);
        if (!product) return itemError(write.id ?? 0);
        const sku = product.meta_data.find((meta) => meta.key === "_kg_supplier_sku")?.value;
        if (failSkus.has(String(sku))) return itemError(product.id);
        applyWrite(product, write);
        return serialize(product);
      });

      if (batchCalls === options.dropResponseOnBatchCall) return HttpResponse.error();
      return HttpResponse.json({ create: created, update: updated, delete: [] });
    }),
  ];

  return {
    handlers,
    products,
    batchRequests,
    authHeaders,
    listQueries,
    setUnavailable(value: boolean) {
      unavailable = value;
    },
    findBySupplierSku(sku: string): FakeWooProduct | undefined {
      return products.find((product) =>
        product.meta_data.some((meta) => meta.key === "_kg_supplier_sku" && meta.value === sku),
      );
    },
  };
}

export type FakeWooRest = ReturnType<typeof createFakeWooRest>;
