import { getBrandById, type Brand } from "@kg/brand-config";
import type {
  RestProduct,
  RestProductBatchInput,
  RestProductBatchResponse,
  RestProductCategory,
} from "@kg/woo-client/rest";
import { z } from "zod";

import { AppError } from "../errors";
import { buildBrandIdempotencyKey } from "../heartbeat";
import { getBrandPricingConfig } from "../pricing";
import type { SupplierPort } from "../suppliers";
import { resolveSupplierSyncConfig } from "./config";
import {
  planSupplierSync,
  SUPPLIER_META,
  validateFeed,
  type PlannedCreate,
  type PlannedUpdate,
  type SyncRejectedRow,
  type SyncWarning,
} from "./plan";

export const SUPPLIER_FEED_SYNC_TASK = "supplier-feed-sync";

/**
 * Műveletek egy `products/batch` kérésben. A Woo legfeljebb 100-at fogad; az 50 rövidebb kérést ad (a mentésenkénti
 * Omnibus-számítás és webhook miatt), így az írás időkorlátja (`WOO_BATCH_TIMEOUT_MS`) bőven elég.
 */
export const WOO_BATCH_LIMIT = 50;

/** A feed-szinkronhoz szükséges Woo-műveletek (REST v3); az adapter lapoz és képezi le a hibákat. */
export type CatalogWooPort = {
  /** Minden termék, státusztól függetlenül (piszkozat is), meta mezőkkel. */
  listProducts: () => Promise<RestProduct[]>;
  listCategories: () => Promise<RestProductCategory[]>;
  batchProducts: (input: RestProductBatchInput) => Promise<RestProductBatchResponse>;
};

export const supplierFeedSyncPayloadSchema = z.object({
  brandId: z.string().min(1),
  supplierId: z
    .string()
    .max(40)
    .regex(/^[a-z][a-z0-9-]*$/),
  /** A futás azonosítója (ütemezett futásnál a tervezett időpont); ebből lesz az idempotencia-kulcs. */
  runKey: z
    .string()
    .min(1)
    .max(70)
    .regex(/^[A-Za-z0-9:._-]+$/),
});

export type SupplierFeedSyncPayload = z.infer<typeof supplierFeedSyncPayloadSchema>;

export type SyncFailure = {
  supplierSku: string;
  productId: number | null;
  code: string;
};

export type SupplierFeedSyncResult = {
  brandId: string;
  supplierId: string;
  idempotencyKey: string;
  fetchedAt: string;
  feedItems: number;
  created: number;
  updated: number;
  /** Ebből a feedből eltűnt, „nem elérhető” állapotba tett termékek. */
  markedMissing: number;
  unchanged: number;
  rejected: SyncRejectedRow[];
  warnings: SyncWarning[];
  failed: SyncFailure[];
  /** A sikeresen létrehozott vagy módosított Woo-termékek (reindex és revalidálás ezekre). */
  changedProductIds: number[];
  /** Hány batch utáni `onProductsChanged` (reindex-indítás) hiúsult meg. */
  changeNotificationFailures: number;
  durationMs: number;
};

export type SupplierFeedSyncDeps = {
  supplier: SupplierPort;
  woo: CatalogWooPort;
  /**
   * Minden sikeres batch után a módosult termékekkel (így egy későbbi batch hibája és a retry sem hagyja ki őket a
   * reindexből). A hibája nem állítja meg a szinkront (fail-open), csak a riportban jelenik meg.
   */
  onProductsChanged?: (productIds: number[], batchIndex: number) => Promise<void>;
  /** Alapból a regisztrált brandek (`getBrandById`); teszt ad be `supplierSync` és `pricing` blokkos brandet. */
  resolveBrand?: (brandId: string) => Brand | undefined;
  now?: () => number;
};

/** `supplier-feed-sync:<brand>:<supplier>:<runKey>`: futásonként egy, a retry ugyanazt a futást folytatja. */
export function buildSupplierFeedSyncKey(payload: SupplierFeedSyncPayload): string {
  return buildBrandIdempotencyKey(
    SUPPLIER_FEED_SYNC_TASK,
    payload.brandId,
    `${payload.supplierId}:${payload.runKey}`,
  );
}

export function parseSupplierFeedSyncPayload(input: unknown): SupplierFeedSyncPayload {
  const parsed = supplierFeedSyncPayloadSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("JOB.INVALID_PAYLOAD", {
      cause: parsed.error,
      internalReason: parsed.error.message,
    });
  }
  return parsed.data;
}

type BatchOperation =
  { kind: "create"; planned: PlannedCreate } | { kind: "update"; planned: PlannedUpdate };

type BatchItem = RestProductBatchResponse["create"][number];

function batchItemOutcome(
  item: BatchItem | undefined,
): { ok: true; product: Exclude<BatchItem, { error: unknown }> } | { ok: false; code: string } {
  if (!item) return { ok: false, code: "missing_batch_result" };
  if ("error" in item) return { ok: false, code: item.error.code };
  return { ok: true, product: item };
}

function hasMeta(
  product: { meta_data: Array<{ key: string; value: unknown }> },
  key: string,
  value: string,
) {
  return product.meta_data.some((meta) => meta.key === key && String(meta.value) === value);
}

/**
 * A műveletek batchekre bontása. Ha a listázásban még nincs a beszállítótól termék (első import, vagy a Woo nem adja
 * vissza a meta mezőket), az első létrehozás egyedül megy: a válaszán ellenőrizhető, hogy a meta látszik, mielőtt a
 * többi termék létrejönne.
 */
function toBatches(operations: BatchOperation[], probeFirstCreate: boolean): BatchOperation[][] {
  const batches: BatchOperation[][] = [];
  let rest = operations;
  if (probeFirstCreate && operations[0]?.kind === "create") {
    batches.push([operations[0]]);
    rest = operations.slice(1);
  }
  for (let offset = 0; offset < rest.length; offset += WOO_BATCH_LIMIT) {
    batches.push(rest.slice(offset, offset + WOO_BATCH_LIMIT));
  }
  return batches;
}

/**
 * Feed-szinkron egy brandre és beszállítóra: feed → Zod → leképezés → diff (meta SKU/EAN) → `products/batch`.
 * Újrafuttatható: a diff minden futáskor a Woo aktuális állapotából készül, így egy HTTP-válasszal elhasalt batch
 * után a retry csak a hiányzót hozza létre. A bizonytalan írás (időtúllépés) és a hiányzó meta nem újrapróbálható
 * hibával állítja meg a futást (lásd `CATALOG_SYNC.*`). Törlés soha nincs.
 */
export async function runSupplierFeedSync(
  input: SupplierFeedSyncPayload,
  deps: SupplierFeedSyncDeps,
): Promise<SupplierFeedSyncResult> {
  const payload = parseSupplierFeedSyncPayload(input);
  const brand = (deps.resolveBrand ?? getBrandById)(payload.brandId);
  if (!brand) {
    throw new AppError("BRAND.UNKNOWN_ID", {
      internalReason: `Ismeretlen brandId: ${payload.brandId}`,
    });
  }
  const config = resolveSupplierSyncConfig(brand, payload.supplierId);
  // Árazási config nélkül nincs szinkron (fail-closed): a Woo-ba csak végleges ár kerülhet.
  const pricing = getBrandPricingConfig(brand);

  const now = deps.now ?? Date.now;
  const startedAt = now();

  const catalog = await deps.supplier.fetchCatalog();
  const feed = validateFeed(catalog, config);
  const [products, categories] = await Promise.all([
    deps.woo.listProducts(),
    deps.woo.listCategories(),
  ]);
  const plan = planSupplierSync({ feed, products, categories, config, pricing });

  // Egy üres (vagy teljesen hibás) feed nem teheti a beszállító összes termékét „nem elérhetővé”.
  if (feed.items.length === 0 && plan.existingSupplierProducts > 0) {
    throw new AppError("SUPPLIER.FEED_INVALID", {
      internalReason: `A(z) ${payload.supplierId} feedje egyetlen érvényes tételt sem tartalmaz (${feed.rejected.length} hibás sor), a Woo-ban ${plan.existingSupplierProducts} termék van tőle.`,
    });
  }

  const operations: BatchOperation[] = [
    ...plan.creates.map((planned) => ({ kind: "create" as const, planned })),
    ...plan.updates.map((planned) => ({ kind: "update" as const, planned })),
  ];

  const failed: SyncFailure[] = [];
  const changedProductIds: number[] = [];
  let created = 0;
  let updated = 0;
  let markedMissing = 0;
  let changeNotificationFailures = 0;

  const batches = toBatches(operations, plan.existingSupplierProducts === 0);
  for (const [batchIndex, chunk] of batches.entries()) {
    const creates = chunk.flatMap((op) => (op.kind === "create" ? [op.planned] : []));
    const updates = chunk.flatMap((op) => (op.kind === "update" ? [op.planned] : []));
    const response = await deps.woo.batchProducts({
      ...(creates.length > 0 ? { create: creates.map((planned) => planned.input) } : {}),
      ...(updates.length > 0 ? { update: updates.map((planned) => planned.input) } : {}),
    });

    const batchChanged: number[] = [];
    let createdWithoutMeta = 0;
    creates.forEach((planned, index) => {
      const outcome = batchItemOutcome(response.create[index]);
      if (outcome.ok) {
        created += 1;
        batchChanged.push(outcome.product.id);
        if (
          !hasMeta(outcome.product, SUPPLIER_META.supplier, config.supplierId) ||
          !hasMeta(outcome.product, SUPPLIER_META.supplierSku, planned.supplierSku)
        ) {
          createdWithoutMeta += 1;
        }
      } else {
        failed.push({ supplierSku: planned.supplierSku, productId: null, code: outcome.code });
      }
    });
    updates.forEach((planned, index) => {
      const outcome = batchItemOutcome(response.update[index]);
      if (outcome.ok) {
        if (planned.source === "missing") markedMissing += 1;
        else updated += 1;
        batchChanged.push(planned.productId);
      } else {
        failed.push({
          supplierSku: planned.supplierSku,
          productId: planned.productId,
          code: outcome.code,
        });
      }
    });

    changedProductIds.push(...batchChanged);
    // Ha a Woo nem adja vissza a meta kulcsot, a következő futás nem ismerné fel a terméket, és újra létrehozná.
    if (createdWithoutMeta > 0) {
      throw new AppError("CATALOG_SYNC.META_MISSING", {
        internalReason: `A products/batch válaszában ${createdWithoutMeta} létrehozott terméknél hiányzik a ${SUPPLIER_META.supplier}/${SUPPLIER_META.supplierSku} meta (${created} termék jött létre ebben a futásban).`,
      });
    }
    if (batchChanged.length > 0 && deps.onProductsChanged) {
      try {
        await deps.onProductsChanged(batchChanged, batchIndex);
      } catch {
        // A Woo-írás már megtörtént; a kimaradt reindexet az éjszakai teljes újraindexelés pótolja.
        changeNotificationFailures += 1;
      }
    }
  }

  return {
    brandId: brand.id,
    supplierId: payload.supplierId,
    idempotencyKey: buildSupplierFeedSyncKey(payload),
    fetchedAt: catalog.fetchedAt,
    feedItems: catalog.items.length,
    created,
    updated,
    markedMissing,
    unchanged: plan.unchanged,
    rejected: plan.rejected,
    warnings: plan.warnings,
    failed,
    changedProductIds,
    changeNotificationFailures,
    durationMs: Math.max(0, now() - startedAt),
  };
}
