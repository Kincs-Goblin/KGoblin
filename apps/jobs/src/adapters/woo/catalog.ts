import type { Brand } from "@kg/brand-config";
import { isWooError, type WooError } from "@kg/woo-client";
import { createRestClient, type RestClient } from "@kg/woo-client/rest";

import type { CatalogWooPort } from "../../domain/catalog-sync";
import { getBrandWooCredentials } from "../../domain/env";
import { AppError } from "../../domain/errors";

const PAGE_SIZE = 100;
/** Biztonsági korlát a lapozásra (100 000 termék); egy hibás végpont se pörögjön végtelenül. */
const MAX_PAGES = 1000;

/**
 * A `products/batch` írás időkorlátja. Egy 50 tételes batch mentésenként Omnibus-számítást és webhook-sorba
 * állítást futtat a Woo-ban, ami egy VPS-en jóval 15 s (a kliens alapértéke) fölé mehet; a 120 s a task 300 s-os
 * `maxDuration`-jén belül marad. Időtúllépésnél a Woo befejezheti az írást, ezért az bizonytalan kimenet
 * (`CATALOG_SYNC.WRITE_UNCERTAIN`), nem automatikusan újrapróbálható.
 */
export const WOO_BATCH_TIMEOUT_MS = 120_000;

function isUncertainWrite(error: WooError): boolean {
  // Státusz nélküli `WOO.UNAVAILABLE`: időtúllépés vagy hálózati hiba, a kérés elérhette a Woo-t. HTTP-válasznál
  // (5xx is) a Woo már befejezte a kérést, így a következő listázás látja, ami létrejött.
  return error.code === "WOO.UNAVAILABLE" && error.status === undefined;
}

function isRejected(error: WooError): boolean {
  // A 401/403/429-et a woo-client szándékosan `WOO.UNAVAILABLE`-ként adja (WAF, kéréskorlát); a többi 4xx a mi
  // kérésünk hibája, újrapróba nem segít.
  return (
    error.code !== "WOO.UNAVAILABLE" &&
    error.status !== undefined &&
    error.status >= 400 &&
    error.status < 500
  );
}

/** A woo-client `WooError`-ját a jobok hibakódjára képezi (a REST kliens üzenete már titok nélküli). */
function toAppError(error: unknown, operation: string, write = false): unknown {
  if (!isWooError(error)) return error;
  const code =
    write && isUncertainWrite(error)
      ? "CATALOG_SYNC.WRITE_UNCERTAIN"
      : isRejected(error)
        ? "CATALOG_SYNC.WOO_REJECTED"
        : error.code === "WOO.UNAVAILABLE"
          ? "WOO.UNAVAILABLE"
          : "WOO.INVALID_RESPONSE";
  return new AppError(code, {
    cause: error,
    internalReason: `Woo REST v3 ${operation}: ${error.message}`,
  });
}

async function collectPages<T>(fetchPage: (page: number) => Promise<T[]>): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const items = await fetchPage(page);
    all.push(...items);
    if (items.length < PAGE_SIZE) return all;
  }
  throw new AppError("WOO.INVALID_RESPONSE", {
    internalReason: `Woo REST v3 lapozás: több mint ${MAX_PAGES} oldal`,
  });
}

/**
 * A feed-szinkron Woo-portja a REST v3 kliens fölött: azonosító szerint növekvő (stabil) lapozás és hibakód-leképezés.
 * Az írás külön klienst kaphat hosszabb időkorláttal.
 */
export function createWooCatalogAdapter(
  rest: RestClient,
  writeRest: RestClient = rest,
): CatalogWooPort {
  return {
    async listProducts() {
      try {
        return await collectPages((page) =>
          rest.listProducts({
            page,
            perPage: PAGE_SIZE,
            status: "any",
            orderby: "id",
            order: "asc",
          }),
        );
      } catch (error) {
        throw toAppError(error, "products");
      }
    },
    async listCategories() {
      try {
        return await collectPages((page) =>
          rest.listProductCategories({ page, perPage: PAGE_SIZE, orderby: "id", order: "asc" }),
        );
      } catch (error) {
        throw toAppError(error, "products/categories");
      }
    },
    async batchProducts(input) {
      try {
        return await writeRest.batchProducts(input);
      } catch (error) {
        throw toAppError(error, "products/batch", true);
      }
    },
  };
}

/** A brand REST v3 hitelesítő adataival (`WOO_<BRAND>_*`); hiányzó változónál `JOB.CONFIG_MISSING`. */
export function createWooCatalogAdapterForBrand(
  brand: Brand,
  options: { env?: NodeJS.ProcessEnv; fetch?: typeof fetch; batchTimeoutMs?: number } = {},
): CatalogWooPort {
  const credentials = getBrandWooCredentials(brand, options.env);
  try {
    return createWooCatalogAdapter(
      createRestClient({ ...credentials, fetch: options.fetch }),
      createRestClient({
        ...credentials,
        fetch: options.fetch,
        timeoutMs: options.batchTimeoutMs ?? WOO_BATCH_TIMEOUT_MS,
      }),
    );
  } catch (error) {
    // Érvénytelen vagy nem HTTPS külső Woo-cím: konfigurációs hiba, nem újrapróbálható kiesés.
    if (!isWooError(error)) throw error;
    throw new AppError("JOB.CONFIG_MISSING", { cause: error, internalReason: error.message });
  }
}
