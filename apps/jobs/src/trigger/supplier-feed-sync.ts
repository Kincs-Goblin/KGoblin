import { brands, getBrandById } from "@kg/brand-config";
import { AbortTaskRunError, idempotencyKeys, logger, schedules, task } from "@trigger.dev/sdk";

import { createSupplierAdapter } from "../adapters/suppliers";
import { createWooCatalogAdapterForBrand } from "../adapters/woo/catalog";
import {
  assertSupplierActive,
  buildSupplierFeedSyncKey,
  listSupplierSyncTargets,
  parseSupplierFeedSyncPayload,
  runSupplierFeedSync,
  type SupplierFeedSyncPayload,
  type SupplierFeedSyncResult,
} from "../domain/catalog-sync";
import { AppError, isAppError } from "../domain/errors";
import { resolveSupplierAdapterName } from "../domain/suppliers";
import { triggerReindexSearch } from "./reindex-search";

function handleTaskError(error: unknown): never {
  if (isAppError(error) && !error.retryable) {
    throw new AbortTaskRunError(`[${error.code}] ${error.userMessage}`);
  }
  throw error;
}

/**
 * Sorosítás: két futás ugyanarra a brand+beszállítóra (kézi és ütemezett, vagy egy lassú és a következő óránkénti)
 * ugyanabból a Woo-állapotból diffelne, és mindkettő létrehozná ugyanazokat a termékeket. A `<brand>:<supplier>`
 * `concurrencyKey`-en egyszerre egy futás (`perKey: 1`); mivel a kulcs nélküli futás (pl. dashboard „Test”) közös
 * poolban, a kulcsosokkal párhuzamosan menne, a task összesen is egy futást enged (`total: 1`), mint az
 * `issue-invoice`. Ára: a brandek és beszállítók szinkronja egymás után fut, ami óránkénti futásnál elfér.
 */
export const SUPPLIER_FEED_SYNC_CONCURRENCY = { perKey: 1, total: 1 } as const;

export function buildSupplierFeedSyncConcurrencyKey(brandId: string, supplierId: string): string {
  return `${brandId}:${supplierId}`;
}

/**
 * Egy brand egy beszállítójának feed-szinkronja. A módosult termékekre batchenként indítja a `reindex-search`
 * taskot; a storefront-cache revalidálását a Woo `product.*` webhookja végzi (a REST-írás váltja ki).
 * Újrapróba csak HTTP-választ adó Woo- vagy beszállítói kiesésnél (a diff akkor friss állapotból készül); a bizonytalan
 * írás és a hiányzó meta nem újrapróbálható, ilyenkor riasztás megy, és a következő ütemezett futás folytatja.
 */
export const supplierFeedSyncTask = task({
  id: "supplier-feed-sync",
  concurrency: SUPPLIER_FEED_SYNC_CONCURRENCY,
  retry: {
    maxAttempts: 3,
    minTimeoutInMs: 10_000,
    maxTimeoutInMs: 60_000,
    factor: 2,
    randomize: true,
  },
  run: async (input: SupplierFeedSyncPayload): Promise<SupplierFeedSyncResult> => {
    try {
      const payload = parseSupplierFeedSyncPayload(input);
      const brand = getBrandById(payload.brandId);
      if (!brand) {
        throw new AppError("BRAND.UNKNOWN_ID", {
          internalReason: `Ismeretlen brandId: ${payload.brandId}`,
        });
      }
      assertSupplierActive(payload.supplierId, process.env);

      const result = await runSupplierFeedSync(payload, {
        supplier: createSupplierAdapter(resolveSupplierAdapterName(process.env)),
        woo: createWooCatalogAdapterForBrand(brand),
        onProductsChanged: async (productIds, batchIndex) => {
          try {
            await triggerReindexSearch({
              brandId: brand.id,
              productIds,
              correlationId: `${payload.supplierId}:${payload.runKey}:b${batchIndex}`,
            });
          } catch (error) {
            logger.warn("reindex-search indítása sikertelen", {
              brandId: brand.id,
              batchIndex,
              code: isAppError(error) ? error.code : "APP.UNEXPECTED",
            });
            throw error;
          }
        },
      });

      // A riportban nincs titok: SKU, sorazonosító és hibakód.
      logger.info("Supplier feed sync completed", {
        brandId: result.brandId,
        supplierId: result.supplierId,
        idempotencyKey: result.idempotencyKey,
        feedItems: result.feedItems,
        created: result.created,
        updated: result.updated,
        markedMissing: result.markedMissing,
        unchanged: result.unchanged,
        rejected: result.rejected.length,
        warnings: result.warnings.length,
        failed: result.failed.length,
        changeNotificationFailures: result.changeNotificationFailures,
      });
      if (result.failed.length > 0) {
        logger.warn("Supplier feed sync: sikertelen Woo batch-tételek", { failed: result.failed });
      }
      return result;
    } catch (error) {
      handleTaskError(error);
    }
  },
});

/** A `supplier-feed-sync` indítása futásonkénti idempotencia-kulccsal (`supplier-feed-sync:<brand>:<supplier>:<runKey>`). */
export async function triggerSupplierFeedSync(input: SupplierFeedSyncPayload) {
  const payload = parseSupplierFeedSyncPayload(input);
  const brand = getBrandById(payload.brandId);
  if (!brand) {
    throw new AppError("BRAND.UNKNOWN_ID", {
      internalReason: `Ismeretlen brandId: ${payload.brandId}`,
    });
  }
  const normalized = { ...payload, brandId: brand.id };
  const idempotencyKey = await idempotencyKeys.create(buildSupplierFeedSyncKey(normalized), {
    scope: "global",
  });
  return supplierFeedSyncTask.trigger(normalized, {
    idempotencyKey,
    concurrencyKey: buildSupplierFeedSyncConcurrencyKey(brand.id, normalized.supplierId),
  });
}

/**
 * Óránkénti ütemezés: brandenként és beszállítónként egy `supplier-feed-sync` futás. A `runKey` a tervezett
 * időpont, így az ütemező retryja ugyanazt a futást nem indítja kétszer. `supplierSync` blokk nélkül nem csinál semmit.
 */
export const scheduledSupplierFeedSyncTask = schedules.task({
  id: "scheduled-supplier-feed-sync",
  cron: "15 * * * *",
  run: async (payload) => {
    try {
      const runKey = `scheduled-${payload.timestamp.toISOString()}`;
      const triggered: Array<{ brandId: string; supplierId: string; runId: string }> = [];
      const failed: Array<{ brandId: string; supplierId: string; code: string }> = [];
      for (const target of listSupplierSyncTargets(brands, process.env)) {
        if (!target.active) {
          logger.info("Supplier feed sync kihagyva: a SUPPLIER_ADAPTER másik beszállítót választ", {
            brandId: target.brandId,
            supplierId: target.supplierId,
          });
          continue;
        }
        // Egy célpont indítási hibája ne hagyja ki a többit.
        try {
          const handle = await triggerSupplierFeedSync({
            brandId: target.brandId,
            supplierId: target.supplierId,
            runKey,
          });
          triggered.push({
            brandId: target.brandId,
            supplierId: target.supplierId,
            runId: handle.id,
          });
        } catch (error) {
          failed.push({
            brandId: target.brandId,
            supplierId: target.supplierId,
            code: isAppError(error) ? error.code : "APP.UNEXPECTED",
          });
        }
      }
      if (failed.length > 0) {
        logger.error("Supplier feed sync indítása sikertelen", { runKey, failed });
        throw new AppError("APP.UNEXPECTED", {
          internalReason: `${failed.length} feed-szinkron nem indult el (${runKey}).`,
        });
      }
      return { runKey, triggered };
    } catch (error) {
      handleTaskError(error);
    }
  },
});
