import type { Brand } from "@kg/brand-config";
import { isWooError } from "@kg/woo-client";
import { createRestClient, type RestClient } from "@kg/woo-client/rest";

import type { CatalogWooPort } from "../../domain/catalog-sync";
import { getBrandWooCredentials } from "../../domain/env";
import { AppError } from "../../domain/errors";

const PAGE_SIZE = 100;
/** Biztonsági korlát a lapozásra (100 000 termék); egy hibás végpont se pörögjön végtelenül. */
const MAX_PAGES = 1000;

/** A woo-client `WooError`-ját a jobok hibakódjára képezi (a REST kliens üzenete már titok nélküli). */
function toAppError(error: unknown, operation: string): unknown {
  if (!isWooError(error)) return error;
  return new AppError(
    error.code === "WOO.UNAVAILABLE" ? "WOO.UNAVAILABLE" : "WOO.INVALID_RESPONSE",
    {
      cause: error,
      internalReason: `Woo REST v3 ${operation}: ${error.message}`,
    },
  );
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

/** A feed-szinkron Woo-portja a REST v3 kliens fölött: lapozás és hibakód-leképezés. */
export function createWooCatalogAdapter(rest: RestClient): CatalogWooPort {
  return {
    async listProducts() {
      try {
        return await collectPages((page) =>
          rest.listProducts({ page, perPage: PAGE_SIZE, status: "any" }),
        );
      } catch (error) {
        throw toAppError(error, "products");
      }
    },
    async listCategories() {
      try {
        return await collectPages((page) =>
          rest.listProductCategories({ page, perPage: PAGE_SIZE }),
        );
      } catch (error) {
        throw toAppError(error, "products/categories");
      }
    },
    async batchProducts(input) {
      try {
        return await rest.batchProducts(input);
      } catch (error) {
        throw toAppError(error, "products/batch");
      }
    },
  };
}

/** A brand REST v3 hitelesítő adataival (`WOO_<BRAND>_*`); hiányzó változónál `JOB.CONFIG_MISSING`. */
export function createWooCatalogAdapterForBrand(
  brand: Brand,
  options: { env?: NodeJS.ProcessEnv; fetch?: typeof fetch } = {},
): CatalogWooPort {
  const credentials = getBrandWooCredentials(brand, options.env);
  try {
    return createWooCatalogAdapter(createRestClient({ ...credentials, fetch: options.fetch }));
  } catch (error) {
    // Érvénytelen vagy nem HTTPS külső Woo-cím: konfigurációs hiba, nem újrapróbálható kiesés.
    if (!isWooError(error)) throw error;
    throw new AppError("JOB.CONFIG_MISSING", { cause: error, internalReason: error.message });
  }
}
