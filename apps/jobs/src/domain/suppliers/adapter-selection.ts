import { AppError } from "../errors";

/** Az ismert beszállítói adapterek. Valódi beszállító a kiválasztása után (KG-35) kerül ide. */
export const supplierAdapterNames = ["fake"] as const;

export type SupplierAdapterName = (typeof supplierAdapterNames)[number];

/** Csak ezekben a `NODE_ENV` értékekben van a `SUPPLIER_ADAPTER`-nek alapértéke (fake). */
const fakeDefaultEnvs: ReadonlySet<string> = new Set(["development", "test"]);

function isSupplierAdapterName(value: string): value is SupplierAdapterName {
  return (supplierAdapterNames as readonly string[]).includes(value);
}

/**
 * A használt beszállítói adapter a `SUPPLIER_ADAPTER` változóból.
 * Üres értéknél csak `NODE_ENV=development` vagy `test` mellett fut a fake, így valódi beszállító csak kifejezett
 * beállításra. Minden más környezetben (hiányzó, `production`, `staging` stb. `NODE_ENV`) nincs alapérték
 * (fail-closed): ott kötelező kimondani, melyik adapter fut, így deployolt workerben sem megy csendben a fake-hez rendelés.
 */
export function resolveSupplierAdapterName(
  raw: NodeJS.ProcessEnv = process.env,
): SupplierAdapterName {
  const value = raw.SUPPLIER_ADAPTER?.trim().toLowerCase();
  if (!value) {
    if (!fakeDefaultEnvs.has(raw.NODE_ENV ?? "")) {
      throw new AppError("JOB.CONFIG_MISSING", {
        internalReason: "Hiányzó kötelező környezeti változó: SUPPLIER_ADAPTER",
      });
    }
    return "fake";
  }
  if (!isSupplierAdapterName(value)) {
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `Ismeretlen beszállítói adapter a SUPPLIER_ADAPTER változóban (ismert: ${supplierAdapterNames.join(", ")})`,
    });
  }
  return value;
}
