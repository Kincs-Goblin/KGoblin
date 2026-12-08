import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CartProvider, EMPTY_CART_DTO, type CartDto } from "@/entities/cart";

import { CartPageContent } from "./cart-page-content";

afterEach(() => vi.unstubAllGlobals());

it("a tételsorban a kupon előtti részösszeget mutatja, ha a Woo külön tételvégösszeget küld", async () => {
  const subtotal = { amount: "16990", currency: "HUF", minorUnit: 0 };
  const discountedTotal = { ...subtotal, amount: "15291" };
  const cart: CartDto = {
    ...EMPTY_CART_DTO,
    items: [
      {
        key: "lamp",
        productId: 25,
        quantity: 1,
        name: "LumiBar Pro",
        slug: "lumibar-pro",
        sku: "KG-GMR-LT-008",
        image: null,
        variation: [],
        unitPrice: subtotal,
        regularPrice: subtotal,
        lineSubtotal: subtotal,
        lineTotal: discountedTotal,
      },
    ],
    itemsCount: 1,
    totals: {
      ...EMPTY_CART_DTO.totals,
      items: subtotal,
      discount: { ...subtotal, amount: "1699" },
      total: discountedTotal,
    },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ ok: true, cart })),
  );

  render(
    <CartProvider brandId="gamer">
      <CartPageContent locale="hu-HU" />
    </CartProvider>,
  );

  expect(await screen.findByTestId("cart-line-total")).toHaveTextContent("16 990 Ft");
  expect(screen.getByTestId("cart-discount")).toHaveTextContent("−1699 Ft");
  expect(screen.getByTestId("cart-total")).toHaveTextContent("15 291 Ft");
});
