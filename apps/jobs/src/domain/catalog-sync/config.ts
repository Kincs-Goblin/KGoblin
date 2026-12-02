import type { Brand } from "@kg/brand-config";

import { AppError } from "../errors";
import { resolveSupplierAdapterName } from "../suppliers";

/** Csak a HUF-nak van alapértéke (egész Ft, mint a minor unit); más pénznemnél kötelező megadni. */
const HUF_DEFAULT_DECIMALS: Readonly<Record<string, number>> = { HUF: 0 };

export type UnavailableAction = "outofstock" | "draft";

/** Egy brand egy beszállítójának alapértékekkel kitöltött szinkron-configja. */
export type SupplierSyncConfig = {
  brandId: string;
  supplierId: string;
  /** A brand pénzneme; ettől eltérő pénznemű feed-sor nem kerül át. */
  currency: string;
  categoryMap: Readonly<Record<string, string>>;
  attributeMap: Readonly<Record<string, string>>;
  newProductStatus: "draft" | "publish";
  onZeroStock: UnavailableAction;
  onMissing: UnavailableAction;
  wooPriceDecimals: number;
};

export type SupplierSyncTarget = {
  brandId: string;
  supplierId: string;
  /** `false`, ha a környezet `SUPPLIER_ADAPTER` értéke másik beszállítót választ: ilyenkor nem fut szinkron. */
  active: boolean;
};

/** A brand `supplierSync` blokkja a beszállítóra; hiányában nincs szinkron (`JOB.CONFIG_MISSING`). */
export function resolveSupplierSyncConfig(brand: Brand, supplierId: string): SupplierSyncConfig {
  const supplier = brand.supplierSync?.suppliers.find((candidate) => candidate.id === supplierId);
  if (!brand.supplierSync || !supplier) {
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `A(z) "${brand.id}" brandhez nincs supplierSync-beállítás a(z) "${supplierId}" beszállítóra.`,
    });
  }
  const currency = brand.currency.toUpperCase();
  const wooPriceDecimals = brand.supplierSync.wooPriceDecimals ?? HUF_DEFAULT_DECIMALS[currency];
  if (wooPriceDecimals === undefined) {
    // Hibás tizedesjeggyel az ár százszoros lenne (1999 cent → „1999” EUR); ezt nem találgatjuk.
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `A(z) "${brand.id}" brand ${currency} pénzneméhez kötelező a supplierSync.wooPriceDecimals.`,
    });
  }
  return {
    brandId: brand.id,
    supplierId,
    currency,
    categoryMap: supplier.categoryMap ?? {},
    attributeMap: supplier.attributeMap ?? {},
    newProductStatus: supplier.newProductStatus ?? "draft",
    onZeroStock: supplier.onZeroStock ?? "outofstock",
    onMissing: supplier.onMissing ?? "outofstock",
    wooPriceDecimals,
  };
}

/**
 * A beszállító szinkronja csak akkor fut, ha a környezet `SUPPLIER_ADAPTER` értéke is őt választja. A brand-config
 * minden környezetben ugyanaz, így ez akadályozza meg, hogy a demóra szánt fake katalógus az éles Woo-ba kerüljön.
 */
export function assertSupplierActive(supplierId: string, env: NodeJS.ProcessEnv): void {
  const adapter = resolveSupplierAdapterName(env);
  if (adapter !== supplierId) {
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `A SUPPLIER_ADAPTER (${adapter}) nem a szinkronizálandó beszállító (${supplierId}).`,
    });
  }
}

/**
 * Az ütemezett futás célpontjai brandenként és beszállítónként. Ha egy brandnek sincs `supplierSync` blokkja,
 * a `SUPPLIER_ADAPTER` változót sem olvassa (kikapcsolt állapotban a futás nem hibázik).
 */
export function listSupplierSyncTargets(
  allBrands: readonly Brand[],
  env: NodeJS.ProcessEnv,
): SupplierSyncTarget[] {
  const configured = allBrands.flatMap((brand) =>
    (brand.supplierSync?.suppliers ?? []).map((supplier) => ({
      brandId: brand.id,
      supplierId: supplier.id,
    })),
  );
  if (configured.length === 0) return [];
  const adapter = resolveSupplierAdapterName(env);
  return configured.map((target) => ({ ...target, active: target.supplierId === adapter }));
}
