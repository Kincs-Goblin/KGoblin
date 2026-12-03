import { assertMinorAmount } from "./integer";

/**
 * A kg-headless `Omnibus::calculate_omnibus_state` akció-feltétele: akció csak `0 < akciós ár < normál ár`
 * esetén van. Ettől eltérő akciós árat nem küldünk, így a Woo-ban és az ártörténetben sem lesz félrevezető akció.
 */
export function isOmnibusSale(regularMinor: number, saleMinor: number): boolean {
  return saleMinor > 0 && saleMinor < regularMinor;
}

/**
 * Minor unit → Woo REST v3 árstring float nélkül; a kg-headless `Omnibus::format_int_to_price_string` párja, és a
 * `parse_price_to_int` pontosan visszaolvassa. Pl. 41990 (decimals=0) → "41990", 1999 (decimals=2) → "19.99".
 */
export function formatMinorForWoo(minor: number, decimals: number): string {
  assertMinorAmount(minor, "minor");
  if (decimals <= 0) {
    return String(minor);
  }
  const padded = String(minor).padStart(decimals + 1, "0");
  return `${padded.slice(0, -decimals)}.${padded.slice(-decimals)}`;
}

export type WooPriceFields = {
  regular_price: string;
  /** Üres string: az akció törlése a Woo-ban. */
  sale_price: string;
};

/**
 * A Woo REST v3 termék-ármezői. Az Omnibus-ártörténetet és a 30 napos legalacsonyabb árat a kg-headless
 * mentéskor maga vezeti; a jobok csak a végleges normál és akciós árat írják.
 */
export function toWooPriceFields(
  prices: { regularMinor: number; saleMinor: number | null },
  decimals: number,
): WooPriceFields {
  const { regularMinor, saleMinor } = prices;
  return {
    regular_price: formatMinorForWoo(regularMinor, decimals),
    sale_price:
      saleMinor !== null && isOmnibusSale(regularMinor, saleMinor)
        ? formatMinorForWoo(saleMinor, decimals)
        : "",
  };
}
