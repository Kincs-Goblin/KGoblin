import {
  resolveSupplierAdapterName,
  type SupplierAdapterName,
  type SupplierPort,
} from "../../domain/suppliers";
import { createFakeSupplierAdapter } from "./fake";

/** A név szerinti beszállítói adapter; a taskok ezen keresztül kapják a `SupplierPort`-ot. */
export function createSupplierAdapter(name: SupplierAdapterName): SupplierPort {
  switch (name) {
    case "fake":
      return createFakeSupplierAdapter();
  }
}

/** Adapter a `SUPPLIER_ADAPTER` változó szerint (lokálisan és tesztben alapból a fake). */
export function createSupplierAdapterFromEnv(raw: NodeJS.ProcessEnv = process.env): SupplierPort {
  return createSupplierAdapter(resolveSupplierAdapterName(raw));
}
