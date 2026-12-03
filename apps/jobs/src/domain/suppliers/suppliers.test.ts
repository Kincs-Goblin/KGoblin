import { describe, expect, it } from "vitest";

import { AppError, isAppError, jobErrorCatalog, type JobErrorCode } from "../errors";
import {
  buildForwardOrderReference,
  isSupplierOperationError,
  parseSupplierOrderLookup,
  parseSupplierOrderRequest,
  resolveSupplierAdapterName,
  supplierOperationErrorCodes,
  supplierTransportError,
  type SupplierOperation,
  type SupplierTransportPhase,
} from "./index";

function catchError(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    if (isAppError(error)) return error;
    throw error;
  }
  throw new Error("Hibát kellett volna dobnia");
}

const validRequest = {
  orderReference: "forward-order:gamer:1042",
  lines: [{ supplierSku: "FAKE-KB-001", quantity: 1 }],
  shippingAddress: {
    name: "Teszt Elek",
    addressLine1: "Fő utca 1.",
    postcode: "1011",
    city: "Budapest",
    country: "HU",
    email: "teszt.elek@example.com",
  },
};

describe("suppliers domain: hibakódok", () => {
  it.each<[JobErrorCode, number, boolean]>([
    ["SUPPLIER.UNAVAILABLE", 503, true],
    ["SUPPLIER.INVALID_RESPONSE", 502, true],
    ["SUPPLIER.ORDER_REJECTED", 409, false],
    ["SUPPLIER.ORDER_NOT_FOUND", 404, false],
    ["SUPPLIER.ORDER_FORWARD_UNCERTAIN", 504, false],
    ["SUPPLIER.FEED_INVALID", 422, false],
  ])("%s: HTTP %i, retryable=%s", (code, status, retryable) => {
    expect(jobErrorCatalog[code]).toMatchObject({ status, retryable });
  });

  it("minden műveleti hibakód szerepel a katalógusban", () => {
    for (const codes of Object.values(supplierOperationErrorCodes)) {
      for (const code of codes) expect(jobErrorCatalog[code]).toBeDefined();
    }
  });
});

describe("suppliers domain: supplierTransportError", () => {
  it.each<[SupplierOperation, SupplierTransportPhase, JobErrorCode, boolean]>([
    ["fetchCatalog", "before_send", "SUPPLIER.UNAVAILABLE", true],
    ["fetchCatalog", "after_send", "SUPPLIER.UNAVAILABLE", true],
    ["placeOrder", "before_send", "SUPPLIER.UNAVAILABLE", true],
    ["placeOrder", "after_send", "SUPPLIER.ORDER_FORWARD_UNCERTAIN", false],
    ["getOrderStatus", "before_send", "SUPPLIER.UNAVAILABLE", true],
    ["getOrderStatus", "after_send", "SUPPLIER.UNAVAILABLE", true],
  ])("%s %s → %s (retryable=%s)", (operation, phase, code, retryable) => {
    const error = supplierTransportError(operation, phase, { internalReason: "teszt" });
    expect(error.code).toBe(code);
    expect(error.retryable).toBe(retryable);
    expect(error.internalReason).toBe("teszt");
    expect(isSupplierOperationError(error, operation)).toBe(true);
  });

  it("a művelethez nem tartozó kódot nem fogadja el a port hibájaként", () => {
    expect(isSupplierOperationError(new AppError("SUPPLIER.FEED_INVALID"), "placeOrder")).toBe(
      false,
    );
    expect(isSupplierOperationError(new Error("x"), "fetchCatalog")).toBe(false);
  });
});

describe("suppliers domain: rendelés-hivatkozás és bemenet", () => {
  it("a hivatkozás a forward-order idempotencia-kulcs (forward-order:<brand>:<orderId>)", () => {
    expect(buildForwardOrderReference("Gamer", 1042)).toBe("forward-order:gamer:1042");
    expect(() => buildForwardOrderReference("gamer", "  ")).toThrow(AppError);
  });

  it("érvényes rendelést változatlanul ad vissza", () => {
    expect(parseSupplierOrderRequest(validRequest)).toEqual(validRequest);
  });

  it.each<[string, unknown]>([
    ["rossz hivatkozás-formátum", { ...validRequest, orderReference: "gamer-1042" }],
    ["másik task kulcsa", { ...validRequest, orderReference: "issue-invoice:gamer:1042" }],
    ["üres sorlista", { ...validRequest, lines: [] }],
    ["nulla mennyiség", { ...validRequest, lines: [{ supplierSku: "FAKE-KB-001", quantity: 0 }] }],
    [
      "duplikált SKU",
      {
        ...validRequest,
        lines: [
          { supplierSku: "FAKE-KB-001", quantity: 1 },
          { supplierSku: "FAKE-KB-001", quantity: 2 },
        ],
      },
    ],
    [
      "kisbetűs országkód",
      { ...validRequest, shippingAddress: { ...validRequest.shippingAddress, country: "hu" } },
    ],
    [
      "hibás email",
      { ...validRequest, shippingAddress: { ...validRequest.shippingAddress, email: "nem-email" } },
    ],
  ])("%s → JOB.INVALID_PAYLOAD, személyes adat nélkül", (_case, input) => {
    const error = catchError(() => parseSupplierOrderRequest(input));
    expect(error.code).toBe("JOB.INVALID_PAYLOAD");
    expect(error.retryable).toBe(false);
    expect(error.internalReason).not.toContain("Teszt Elek");
    expect(error.internalReason).not.toContain("nem-email");
    expect(error.internalReason).not.toContain("Fő utca");
  });

  it("a státuszlekérdezés hivatkozást kér, a beszállítói azonosító opcionális", () => {
    expect(parseSupplierOrderLookup({ orderReference: "forward-order:gamer:1042" })).toEqual({
      orderReference: "forward-order:gamer:1042",
    });
    expect(catchError(() => parseSupplierOrderLookup({ supplierOrderId: "X-1" })).code).toBe(
      "JOB.INVALID_PAYLOAD",
    );
  });
});

describe("suppliers domain: resolveSupplierAdapterName", () => {
  it.each<[string, NodeJS.ProcessEnv, string]>([
    ["üres env lokálisan", { NODE_ENV: "development" }, "fake"],
    ["üres env tesztben", { NODE_ENV: "test" }, "fake"],
    ["kifejezett fake élesben", { NODE_ENV: "production", SUPPLIER_ADAPTER: " Fake " }, "fake"],
  ])("%s → %s", (_case, env, expected) => {
    expect(resolveSupplierAdapterName(env)).toBe(expected);
  });

  it.each<[string, NodeJS.ProcessEnv]>([
    ["hiányzó változó élesben (fail-closed)", { NODE_ENV: "production" }],
    ["hiányzó változó staging környezetben", { NODE_ENV: "staging" }],
    ["hiányzó változó NODE_ENV nélkül", {}],
    ["üres változó élesben", { NODE_ENV: "production", SUPPLIER_ADAPTER: "  " }],
    ["ismeretlen adapter", { NODE_ENV: "test", SUPPLIER_ADAPTER: "acme" }],
  ])("%s → JOB.CONFIG_MISSING", (_case, env) => {
    const error = catchError(() => resolveSupplierAdapterName(env));
    expect(error.code).toBe("JOB.CONFIG_MISSING");
    expect(error.retryable).toBe(false);
    expect(error.internalReason).toMatch(/SUPPLIER_ADAPTER/);
  });
});
