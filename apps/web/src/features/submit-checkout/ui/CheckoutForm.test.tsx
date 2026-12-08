import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EMPTY_CART_DTO, useCart } from "@/entities/cart";

import { checkoutTexts } from "../config/texts";
import { CheckoutForm } from "./CheckoutForm";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/entities/cart", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    useCart: vi.fn(),
  };
});

function mockNonEmptyCart(paymentMethods: string[]) {
  vi.mocked(useCart).mockReturnValue({
    cart: {
      ...EMPTY_CART_DTO,
      items: [
        {
          key: "item-1",
          productId: 24,
          quantity: 1,
          name: "LumiBar Pro",
          slug: "lumibar-pro",
          sku: "KG-1",
          image: null,
          variation: [],
          unitPrice: { amount: "10000", currency: "HUF", minorUnit: 0 },
          regularPrice: { amount: "10000", currency: "HUF", minorUnit: 0 },
          lineSubtotal: { amount: "10000", currency: "HUF", minorUnit: 0 },
          lineTotal: { amount: "10000", currency: "HUF", minorUnit: 0 },
        },
      ],
      itemsCount: 1,
      needsPayment: true,
      paymentMethods,
    },
    itemCount: 1,
    loading: false,
    mutating: false,
    pendingKeys: new Set(),
    lastAdded: null,
    dismissAdded: vi.fn(),
    refreshCart: vi.fn(),
    addItem: vi.fn(),
    updateItemQuantity: vi.fn(),
    removeItem: vi.fn(),
    clearCart: vi.fn(),
    applyCoupon: vi.fn(),
    removeCoupon: vi.fn(),
    selectShippingRate: vi.fn(),
    updateShippingAddress: vi.fn(),
  });
}

describe("CheckoutForm fizetési mód szűrés (Woo payment_methods ∩ brand.payments)", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("fail-closed: ha a Woo nem ad vissza aktív fizetési módot, nem kínál fel opciót, elrejti a gateway UI-t és tiltja a beküldést", () => {
    mockNonEmptyCart([]);
    const { rerender } = render(<CheckoutForm brandPayments={["stripe", "barion", "simplepay"]} />);

    expect(screen.getByText(checkoutTexts.noPaymentMethodsError)).toBeInTheDocument();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(screen.queryByText(checkoutTexts.stripeCardLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(checkoutTexts.simplepayNoticeTitle)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: checkoutTexts.submitButton })).toBeDisabled();

    rerender(<CheckoutForm brandPayments={["simplepay"]} />);
    expect(screen.queryByText(checkoutTexts.simplepayNoticeTitle)).not.toBeInTheDocument();
  });

  it("csak a brand és a Woo Store API metszetében szereplő fizetési módokat kínálja fel", () => {
    mockNonEmptyCart(["barion", "cod"]);
    render(<CheckoutForm brandPayments={["stripe", "barion", "simplepay"]} />);

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(1);
    expect(screen.getByRole("radio", { name: /Barion/ })).toBeChecked();
  });

  it("stripePublishableKey nélkül a Stripe opciót sem kínálja fel", () => {
    mockNonEmptyCart(["stripe", "barion"]);
    render(<CheckoutForm brandPayments={["stripe", "barion"]} />);

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(1);
    expect(screen.getByRole("radio", { name: /Barion/ })).toBeChecked();
    expect(screen.queryByRole("radio", { name: /Stripe|Bankkártya/i })).not.toBeInTheDocument();
  });
});
