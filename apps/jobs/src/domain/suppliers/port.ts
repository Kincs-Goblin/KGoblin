import { AppError, type AppErrorOptions, type JobErrorCode } from "../errors";
import type {
  SupplierCatalog,
  SupplierOrderLookup,
  SupplierOrderPlacement,
  SupplierOrderRequest,
  SupplierOrderStatusResult,
} from "./types";

/**
 * Beszállító-független port: minden beszállítói adapter (és a fake) ezt valósítja meg.
 * Hibát kizárólag `AppError`-ként dob, a műveletenként engedett kódokkal (`supplierOperationErrorCodes`).
 */
export type SupplierPort = {
  /**
   * A teljes beszállítói katalógus. A hibás sorok a `rejected` listába kerülnek, nem tűnnek el csendben.
   * Olvasó művelet, ezért az időtúllépés (küldés előtt és után is) újrapróbálható `SUPPLIER.UNAVAILABLE`.
   */
  fetchCatalog: () => Promise<SupplierCatalog>;
  /**
   * Rendelés leadása a beszállítónál az `orderReference` (`forward-order:<brand>:<orderId>`) hivatkozással.
   * - küldés előtti hiba (kapcsolódás, DNS, időtúllépés küldés előtt): `SUPPLIER.UNAVAILABLE`, újrapróbálható;
   * - a beszállító egyértelműen elutasította: `SUPPLIER.ORDER_REJECTED`, nem újrapróbálható;
   * - minden olyan kimenet, ahol a kérés elérhette a beszállítót, de nincs egyértelmű válasz (időtúllépés
   *   küldés után, 5xx, értelmezhetetlen sikeres válasz): `SUPPLIER.ORDER_FORWARD_UNCERTAIN`. Ilyenkor nincs
   *   vak újrapróba: a rendelés `forward_uncertain` állapotba kerül, és kézi ellenőrzés következik.
   */
  placeOrder: (request: SupplierOrderRequest) => Promise<SupplierOrderPlacement>;
  /**
   * Rendelés státusza és csomagkövetése. Bizonytalan `placeOrder` után a hivatkozással is kereshető.
   * Ismeretlen rendelésnél `SUPPLIER.ORDER_NOT_FOUND`.
   */
  getOrderStatus: (lookup: SupplierOrderLookup) => Promise<SupplierOrderStatusResult>;
};

export type SupplierOperation = keyof SupplierPort;

/** Műveletenként a port által dobható hibakódok (a szerződés része). */
export const supplierOperationErrorCodes = {
  fetchCatalog: ["SUPPLIER.UNAVAILABLE", "SUPPLIER.FEED_INVALID"],
  placeOrder: [
    "JOB.INVALID_PAYLOAD",
    "SUPPLIER.UNAVAILABLE",
    "SUPPLIER.ORDER_REJECTED",
    "SUPPLIER.ORDER_FORWARD_UNCERTAIN",
  ],
  getOrderStatus: [
    "JOB.INVALID_PAYLOAD",
    "SUPPLIER.UNAVAILABLE",
    "SUPPLIER.INVALID_RESPONSE",
    "SUPPLIER.ORDER_NOT_FOUND",
  ],
} as const satisfies Record<SupplierOperation, readonly JobErrorCode[]>;

export type SupplierOperationErrorCode<Op extends SupplierOperation> =
  (typeof supplierOperationErrorCodes)[Op][number];

export type SupplierOperationError<Op extends SupplierOperation> = AppError & {
  readonly code: SupplierOperationErrorCode<Op>;
};

export function isSupplierOperationError<Op extends SupplierOperation>(
  error: unknown,
  operation: Op,
): error is SupplierOperationError<Op> {
  return (
    error instanceof AppError &&
    (supplierOperationErrorCodes[operation] as readonly JobErrorCode[]).includes(error.code)
  );
}

/** Hol szakadt meg a hívás: a kérés biztosan nem ment el, vagy elérhette a beszállítót. */
export type SupplierTransportPhase = "before_send" | "after_send";

/**
 * Szállítási hiba (időtúllépés, kapcsolódás, 5xx) leképezése hibakódra; minden adapter ezt használja.
 * Csak a `placeOrder` küldés utáni hibája bizonytalan; az olvasó műveletek bármikor újrapróbálhatók.
 */
export function supplierTransportError(
  operation: SupplierOperation,
  phase: SupplierTransportPhase,
  options?: AppErrorOptions,
): AppError {
  if (operation === "placeOrder" && phase === "after_send") {
    return new AppError("SUPPLIER.ORDER_FORWARD_UNCERTAIN", options);
  }
  return new AppError("SUPPLIER.UNAVAILABLE", options);
}
