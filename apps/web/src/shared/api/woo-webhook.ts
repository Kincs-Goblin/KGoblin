import "server-only";

import { getBrandById, type Brand } from "@kg/brand-config";
import { getBrandEnvPrefix } from "@kg/woo-client";
import { verifyAndParseWooWebhook, type VerifiedWooWebhookEvent } from "@kg/woo-client/webhooks";
import { NextResponse } from "next/server";

import { serverEnv } from "../config/env";
import type { ErrorCode } from "../lib/errors";
import { readBoundedRequestBody } from "./bff-guard";
import { cacheTags } from "./cache-tags";
import type { OrderPaidJobResult } from "./order-paid-jobs";

export type WooWebhookDependencies = {
  revalidate: (tag: string) => void;
  /** Opcionális inkrementális kereső-újraindexelés termékváltozásra (KG-49); fail-open. */
  onProductChange?: (brandId: string, productId: number) => Promise<void>;
  /**
   * Fizetett (`processing`) rendelésre induló háttérjobok (KG-73: `forward-order`, KG-86: `send-order-confirmation`); alapból a route a
   * `triggerOrderPaidJobs`-t köti be. A hibája nem ad 5xx-et (fail-open válasz, lásd `handleWooWebhookRequest`).
   */
  onOrderPaid?: (
    brandId: string,
    orderId: number,
    /** A webhook rendelésének meta-kulcsai (értékek nélkül), a taskonkénti állapot-meta szűréshez. */
    metaKeys: string[],
  ) => Promise<OrderPaidJobResult[]>;
  env?: Record<string, string | undefined>;
  resolveBrand?: (brandId: string) => Brand | undefined;
  /** Alapból a buildkor beégetett `NEXT_PUBLIC_APP_ENV`. */
  appEnv?: string;
};

/** A seed lokális alapértelmezett titka nyilvános, ezért nem lokális környezetben nem fogadható el. */
const LOCAL_DEFAULT_SECRET_PREFIX = "kg_local_";
/** Izolátumonként egyszer naplózunk, hogy aláíratlan kérésekkel ne lehessen teleírni a logot. */
let loggedLocalSecretMisconfig = false;

function webhookError(code: ErrorCode, status: number, message: string) {
  return NextResponse.json({ ok: false, code, message }, { status });
}

export function collectWebhookCacheTags(brandId: string, event: VerifiedWooWebhookEvent): string[] {
  switch (event.topic) {
    case "ping":
    case "order.created":
    case "order.updated":
      return [];
    case "product.created":
    case "product.updated":
    case "product.deleted":
    case "product.restored": {
      const tags = new Set<string>([cacheTags.catalog(brandId)]);
      if (event.payload.slug) {
        tags.add(cacheTags.productSlug(brandId, event.payload.slug));
      }
      for (const category of event.payload.categories) {
        tags.add(cacheTags.category(brandId, category.id));
      }
      return [...tags];
    }
    case "action.created_product_cat":
    case "action.edited_product_cat":
    case "action.delete_product_cat":
    case "category.created":
    case "category.updated":
    case "category.deleted":
      return [cacheTags.catalog(brandId), cacheTags.category(brandId, event.payload.categoryId)];
  }
}

const MAX_WEBHOOK_BODY_BYTES = 1024 * 1024; // 1 MiB

/** Csak a fizetett, teljesítésre váró állapot indít rendelés-jobokat (a task maga is ellenőrzi a Woo-ból). */
const PAID_ORDER_STATUS = "processing";

/** A kimaradt task-indítás kereshető kódja a Workers-logban (riasztási szabály és runbook erre szűr). */
const JOB_TRIGGER_FAILED: ErrorCode = "JOBS.TRIGGER_FAILED";

/**
 * Az aláírt és Zod-dal validált order-webhook rendelés-azonosítója, ha a rendelés fizetett; különben `null`.
 * A task saját Woo-meta írásai is `order.updated` (processing) webhookot váltanak ki. A `forward-order`-nél ezek
 * szándékosan ugyanúgy indítanak (ugyanaz az idempotencia-kulcs, és a task a Woo-meta alapján nem hívja újra a
 * beszállítót). Az email-tasknál viszont egy bukott futás után a saját írása új futást indítana, ezért a taskonkénti
 * állapot-meta szűrése az `order-paid-jobs`-ban van (`ORDER_PAID_TASK_STATE_META`, KG-86).
 */
export function getPaidOrderId(event: VerifiedWooWebhookEvent): number | null {
  if (event.topic !== "order.created" && event.topic !== "order.updated") return null;
  return event.payload.status === PAID_ORDER_STATUS ? event.payload.id : null;
}

/** Az order-webhook rendelésének meta-kulcsai (értékek nélkül: azok személyes adatot hordozhatnak). */
function getOrderMetaKeys(event: VerifiedWooWebhookEvent): string[] {
  if (event.topic !== "order.created" && event.topic !== "order.updated") return [];
  return event.payload.meta_data.map((entry) => entry.key);
}

export async function handleWooWebhookRequest(
  request: Request,
  brandId: string,
  deps: WooWebhookDependencies,
): Promise<NextResponse> {
  const brand = (deps.resolveBrand ?? getBrandById)(brandId);
  if (!brand) {
    return webhookError("BRAND.UNKNOWN_ID", 404, "Ismeretlen brand-azonosító.");
  }

  const env = deps.env ?? process.env;
  const appEnv = deps.appEnv ?? serverEnv.NEXT_PUBLIC_APP_ENV;
  const secret = env[`${getBrandEnvPrefix(brand)}_WEBHOOK_SECRET`]?.trim() ?? "";
  if (appEnv !== "local" && secret.startsWith(LOCAL_DEFAULT_SECRET_PREFIX)) {
    if (!loggedLocalSecretMisconfig) {
      loggedLocalSecretMisconfig = true;
      console.error("[woo-webhook] konfigurációs hiba", {
        brandId: brand.id,
        message: "Lokális alapértelmezett webhook-titok nem lokális környezetben.",
      });
    }
    return webhookError("WEBHOOK.CONFIG_ERROR", 500, "Webhook konfigurációs hiba.");
  }

  const bodyResult = await readBoundedRequestBody(request, MAX_WEBHOOK_BODY_BYTES);
  if (!bodyResult.ok) {
    return webhookError("WEBHOOK.PAYLOAD_TOO_LARGE", 413, "Túl nagy webhook kérés.");
  }
  const rawBody = bodyResult.text;

  let verified;
  try {
    verified = await verifyAndParseWooWebhook({
      brand,
      rawBody,
      headers: request.headers,
      env,
    });
  } catch (error) {
    console.error("[woo-webhook] konfigurációs hiba", {
      brandId: brand.id,
      message: error instanceof Error ? error.message : "Ismeretlen hiba",
    });
    return webhookError("WEBHOOK.CONFIG_ERROR", 500, "Webhook konfigurációs hiba.");
  }

  if (!verified.ok) {
    console.warn("[woo-webhook] elutasított kérés", {
      brandId: brand.id,
      status: verified.status,
      code: verified.code,
    });
    return NextResponse.json(
      { ok: false, code: verified.code, message: verified.message },
      { status: verified.status },
    );
  }

  const revalidated = collectWebhookCacheTags(brand.id, verified.event);
  for (const tag of revalidated) {
    deps.revalidate(tag);
  }

  if (
    deps.onProductChange &&
    (verified.event.topic === "product.created" ||
      verified.event.topic === "product.updated" ||
      verified.event.topic === "product.deleted" ||
      verified.event.topic === "product.restored")
  ) {
    try {
      await deps.onProductChange(brand.id, verified.event.payload.id);
    } catch (error) {
      // Fail-open: a háttérjob-indítás hibája nem ronthatja el a már sikeres cache-revalidálást.
      console.warn("[woo-webhook] reindex-search indítása sikertelen", {
        brandId: brand.id,
        productId: verified.event.payload.id,
        message: error instanceof Error ? error.message : "Ismeretlen hiba",
      });
    }
  }

  // Fail-open válasz: a task-indítás hibája (vagy időtúllépése) után is 200 megy vissza. A Woo a sikertelen
  // kézbesítést nem küldi újra, viszont egymás utáni 5 hiba után letiltja a webhookot, ami a későbbi fizetett
  // rendelések továbbítását is megállítaná (a Woo-viselkedés nem ellenőrzött feltételezés). A kimaradt indítást a
  // `JOBS.TRIGGER_FAILED` kódú hibanapló jelzi, a pótlás kézi (docs/runbooks/forward-order.md).
  const paidOrderId = getPaidOrderId(verified.event);
  let jobs: Array<{ taskId: string; ok: boolean }> | undefined;
  if (paidOrderId !== null && deps.onOrderPaid) {
    let results: OrderPaidJobResult[];
    try {
      results = await deps.onOrderPaid(brand.id, paidOrderId, getOrderMetaKeys(verified.event));
    } catch (error) {
      results = [];
      console.error("[woo-webhook] order-paid jobok indítása sikertelen", {
        code: JOB_TRIGGER_FAILED,
        brandId: brand.id,
        orderId: paidOrderId,
        message: error instanceof Error ? error.message : "Ismeretlen hiba",
      });
    }
    for (const result of results) {
      if (result.ok) continue;
      console.error("[woo-webhook] order-paid task indítása sikertelen", {
        code: JOB_TRIGGER_FAILED,
        brandId: brand.id,
        orderId: paidOrderId,
        taskId: result.taskId,
        reason: result.reason,
        message: result.message,
      });
    }
    jobs = results.map((result) => ({ taskId: result.taskId, ok: result.ok }));
  }

  return NextResponse.json({
    ok: true,
    brand: brand.id,
    topic: verified.event.topic,
    revalidated,
    ...(jobs ? { jobs } : {}),
  });
}
