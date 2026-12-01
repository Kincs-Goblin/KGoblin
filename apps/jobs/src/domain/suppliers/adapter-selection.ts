import { AppError } from "../errors";

/** Az ismert beszállítói adapterek. Valódi beszállító a kiválasztása után (KG-35) kerül ide. */
export const supplierAdapterNames = ["fake"] as const;

export type SupplierAdapterName = (typeof supplierAdapterNames)[number];

function isSupplierAdapterName(value: string): value is SupplierAdapterName {
  return (supplierAdapterNames as readonly string[]).includes(value);
}

/**
 * A használt beszállítói adapter a `SUPPLIER_ADAPTER` változóból.
 * Lokálisan és tesztben üres értéknél a fake fut, így valódi beszállító csak kifejezett beállításra.
 * `NODE_ENV=production` mellett nincs alapérték (fail-closed): ott kötelező kimondani, melyik adapter fut.
 */
export function resolveSupplierAdapterName(
  raw: NodeJS.ProcessEnv = process.env,
): SupplierAdapterName {
  const value = raw.SUPPLIER_ADAPTER?.trim().toLowerCase();
  if (!value) {
    if (raw.NODE_ENV === "production") {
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
