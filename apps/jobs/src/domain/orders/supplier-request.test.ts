import { describe, expect, it } from "vitest";

import { isAppError } from "../errors";
import { buildSupplierOrderRequest } from "./supplier-request";
import { paidOrder } from "./testing";

const reference = "forward-order:gamer:1001";

function reasonOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    if (isAppError(error) && error.code === "FORWARD.ORDER_INVALID") return error.internalReason;
    throw error;
  }
  throw new Error("Hibát kellett volna dobnia");
}

describe("buildSupplierOrderRequest", () => {
  it("a szállítási címből és a tételek SKU-jából képez, az azonos SKU-k mennyiségét összeadja", () => {
    const request = buildSupplierOrderRequest(
      paidOrder({
        line_items: [
          { id: 1, product_id: 10, variation_id: 0, quantity: 1, sku: " FAKE-KB-001 " },
          { id: 2, product_id: 11, variation_id: 0, quantity: 2, sku: "FAKE-MS-002" },
          { id: 3, product_id: 10, variation_id: 0, quantity: 2, sku: "FAKE-KB-001" },
        ],
      }),
      reference,
    );

    expect(request).toEqual({
      orderReference: reference,
      lines: [
        { supplierSku: "FAKE-KB-001", quantity: 3 },
        { supplierSku: "FAKE-MS-002", quantity: 2 },
      ],
      shippingAddress: {
        name: "Teszt Elek",
        addressLine1: "Fő utca 1.",
        postcode: "1011",
        city: "Budapest",
        country: "HU",
        phone: "+36301234567",
      },
    });
  });

  it("a szállítási telefonszám elsőbbséget élvez a számlázásival szemben", () => {
    const order = paidOrder();
    order.shipping = { ...order.shipping!, phone: "+36201112222", country: "hu" };
    const request = buildSupplierOrderRequest(order, reference);
    expect(request.shippingAddress.phone).toBe("+36201112222");
    expect(request.shippingAddress.country).toBe("HU");
  });

  it("hiányzó cím, üres tétellista vagy érvénytelen mennyiség esetén FORWARD.ORDER_INVALID, címadat nélküli okkal", () => {
    expect(
      reasonOf(() => buildSupplierOrderRequest(paidOrder({ line_items: [] }), reference)),
    ).toBe("a rendelésben nincs tétel");
    expect(
      reasonOf(() => buildSupplierOrderRequest(paidOrder({ shipping: undefined }), reference)),
    ).toBe("hiányzó szállítási cím");
    expect(
      reasonOf(() =>
        buildSupplierOrderRequest(
          paidOrder({
            line_items: [{ id: 5, product_id: 1, variation_id: 0, quantity: 1.5, sku: "X" }],
          }),
          reference,
        ),
      ),
    ).toBe("érvénytelen mennyiség (tétel: 5)");

    const order = paidOrder();
    order.shipping = { ...order.shipping!, city: "  ", address_1: "Titkos utca 9." };
    const reason = reasonOf(() => buildSupplierOrderRequest(order, reference));
    expect(reason).toContain("shippingAddress.city");
    expect(reason).not.toContain("Titkos utca");
  });
});
