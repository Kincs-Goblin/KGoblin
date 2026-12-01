import type {
  RestMetaData,
  RestOrder,
  RestOrderLineTax,
  RestOrderTaxLine,
} from "@kg/woo-client/rest";

import { AppError } from "../errors";
import {
  BILLINGO_PERCENT_VAT_RATES,
  type BillingoDocumentInput,
  type BillingoDocumentItemInput,
  type BillingoPartnerInput,
  type BillingoPaymentMethod,
  type BillingoVat,
} from "./billingo-port";

export type InvoiceDraft = {
  partner: BillingoPartnerInput;
  document: Omit<BillingoDocumentInput, "partner_id">;
};

export type InvoiceDraftOptions = {
  vendorId: string;
  blockId: number;
  /** A kiállítás napja a bolt időzónájában (`YYYY-MM-DD`). */
  today: string;
};

/** `kg-headless` HPOS-mezők (`class-kg-checkout-fields.php`). */
export const COMPANY_META = {
  isCompany: "_billing_is_company",
  companyName: "_billing_company_name",
  taxNumber: "_billing_tax_number",
} as const;

const ITEM_UNIT = "db";
const SERVICE_UNIT = "alkalom";
const DEFAULT_SHIPPING_NAME = "Szállítási díj";
const DISCOUNT_NAME = "Kedvezmény";

/**
 * A Woo a HUF végösszeget egész forintra kerekíti, a sorok adóját viszont 6 tizedesig tárolja,
 * ezért a tételek összege legfeljebb 1 Ft-nál kisebb mértékben térhet el a fizetett végösszegtől.
 */
const ROUNDING_TOLERANCE_CENTS = 99;

const PAYMENT_METHOD_MAP: Record<string, BillingoPaymentMethod> = {
  barion: "barion",
  simplepay: "online_bankcard",
  simplepay_wire: "wire_transfer",
  bacs: "wire_transfer",
  cod: "cash_on_delivery",
};

function mappingFailed(reason: string): AppError {
  return new AppError("INVOICE.MAPPING_FAILED", { internalReason: reason });
}

/** Woo pénzösszeg (string, legfeljebb 6 tizedes) → egész fillér, egyetlen kerekítéssel. */
function toCents(...values: string[]): number {
  let sum = 0;
  for (const value of values) {
    const parsed = Number(value === "" ? "0" : value);
    if (!Number.isFinite(parsed)) {
      throw mappingFailed("Érvénytelen pénzösszeg a rendelésben");
    }
    sum += parsed;
  }
  return Math.round(sum * 100);
}

function fromCents(cents: number): number {
  return cents / 100;
}

function readMetaString(meta: readonly RestMetaData[], key: string): string {
  const entry = meta.find((item) => item.key === key);
  if (entry === undefined || entry.value === null || entry.value === undefined) return "";
  return typeof entry.value === "string" || typeof entry.value === "number"
    ? String(entry.value).trim()
    : "";
}

function formatVat(ratePercent: number): BillingoVat | undefined {
  const label = `${String(ratePercent).replace(".", ",")}%`;
  return BILLINGO_PERCENT_VAT_RATES.find((rate) => rate === label);
}

/**
 * Egy rendeléssor ÁFA-kulcsa a sor `taxes[].id` → `tax_lines[].rate_id` → `rate_percent` láncon.
 * Fail-closed: ha nincs, vagy több, vagy összetett, vagy 0%-os kulcs tartozik a sorhoz, nem találgatunk.
 */
function resolveVat(
  taxes: readonly RestOrderLineTax[],
  taxLines: readonly RestOrderTaxLine[],
  label: string,
): BillingoVat {
  const rateIds = [...new Set(taxes.map((tax) => tax.id))].filter((id) =>
    taxLines.some((line) => line.rate_id === id),
  );
  if (rateIds.length !== 1) {
    throw mappingFailed(
      `${label}: ${rateIds.length === 0 ? "nincs" : "több"} ÁFA-kulcs tartozik a sorhoz`,
    );
  }
  const taxLine = taxLines.find((line) => line.rate_id === rateIds[0])!;
  if (taxLine.compound) {
    throw mappingFailed(`${label}: összetett adókulcs nem támogatott`);
  }
  if (taxLine.rate_percent === undefined || taxLine.rate_percent <= 0) {
    throw mappingFailed(`${label}: az ÁFA-kulcs hiányzik vagy 0% (mentesség nem képezhető)`);
  }
  const vat = formatVat(taxLine.rate_percent);
  if (!vat) {
    throw mappingFailed(`${label}: a Billingo nem ismeri a(z) ${taxLine.rate_percent}% kulcsot`);
  }
  return vat;
}

function mapPaymentMethod(wooMethod: string): BillingoPaymentMethod {
  const normalized = wooMethod.trim().toLowerCase();
  if (normalized.startsWith("stripe")) return "online_bankcard";
  return PAYMENT_METHOD_MAP[normalized] ?? "other";
}

function mapPartner(order: RestOrder): BillingoPartnerInput {
  const billing = order.billing;
  if (!billing) {
    throw mappingFailed("Hiányzó számlázási cím");
  }

  const countryCode = billing.country.trim().toUpperCase();
  const postCode = billing.postcode.trim();
  const city = billing.city.trim();
  const street = [billing.address_1.trim(), billing.address_2.trim()].filter(Boolean).join(" ");
  if (!/^[A-Z]{2}$/.test(countryCode) || !postCode || !city || !street) {
    throw mappingFailed("Hiányos számlázási cím (ország, irányítószám, város vagy utca)");
  }

  const address = { country_code: countryCode, post_code: postCode, city, address: street };
  const email = billing.email?.trim();
  const emails = email ? [email] : [];

  if (readMetaString(order.meta_data, COMPANY_META.isCompany) === "yes") {
    const companyName = readMetaString(order.meta_data, COMPANY_META.companyName);
    const taxNumber = readMetaString(order.meta_data, COMPANY_META.taxNumber);
    if (!companyName || !taxNumber) {
      throw mappingFailed("Céges rendelésnél hiányzik a cégnév vagy az adószám");
    }
    return { name: companyName, address, emails, taxcode: taxNumber, tax_type: "HAS_TAX_NUMBER" };
  }

  // Magyar névsorrend: vezetéknév (`last_name`) + keresztnév (`first_name`).
  const name = [billing.last_name.trim(), billing.first_name.trim()].filter(Boolean).join(" ");
  if (!name) {
    throw mappingFailed("Hiányzó vásárlónév");
  }
  return { name, address, emails, tax_type: "NO_TAX_NUMBER" };
}

/**
 * A kedvezményt negatív tételként adjuk át (NAV), a tételsorok kedvezmény előtti bruttó áron szerepelnek.
 * A kedvezmény ÁFA-kulcsonként a Woo sorszintű `subtotal - total` különbségéből adódik, és egyeznie kell a
 * `coupon_lines` összegével. Egyetlen ÁFA-kulcsnál kuponónként egy sor, több kulcsnál kulcsonként egy sor.
 */
function mapDiscountItems(
  order: RestOrder,
  discountByVat: ReadonlyMap<BillingoVat, number>,
): BillingoDocumentItemInput[] {
  const discountCents = [...discountByVat.values()].reduce((sum, cents) => sum + cents, 0);
  const coupons = order.coupon_lines.map((coupon) => ({
    code: coupon.code,
    cents: toCents(coupon.discount, coupon.discount_tax),
  }));
  const couponCents = coupons.reduce((sum, coupon) => sum + coupon.cents, 0);

  if (Math.abs(discountCents - couponCents) > ROUNDING_TOLERANCE_CENTS) {
    throw mappingFailed("A tételsorok kedvezménye nem egyezik a kuponok összegével");
  }
  if (discountCents === 0) return [];

  const buckets = [...discountByVat.entries()].filter(([, cents]) => cents !== 0);
  if (buckets.length === 1) {
    const [vat, bucketCents] = buckets[0]!;
    const discounted = coupons.filter((coupon) => coupon.cents > 0);
    if (discounted.length === 0) {
      throw mappingFailed("Kedvezmény kupon nélkül");
    }
    let remaining = bucketCents;
    return discounted.map((coupon, index) => {
      // A kerekítési maradékot az utolsó kupon viszi, így a sorok összege pontosan a sorszintű kedvezmény.
      const cents = index === discounted.length - 1 ? remaining : coupon.cents;
      remaining -= cents;
      return {
        name: `${DISCOUNT_NAME} (${coupon.code})`,
        unit_price: -fromCents(cents),
        unit_price_type: "gross" as const,
        quantity: 1,
        unit: SERVICE_UNIT,
        vat,
      };
    });
  }

  const codes = coupons.map((coupon) => coupon.code).join(", ");
  return buckets.map(([vat, cents]) => ({
    name: `${DISCOUNT_NAME} (${codes}) - ${vat}`,
    unit_price: -fromCents(cents),
    unit_price_type: "gross" as const,
    quantity: 1,
    unit: SERVICE_UNIT,
    vat,
  }));
}

function mapItems(order: RestOrder): BillingoDocumentItemInput[] {
  const items: BillingoDocumentItemInput[] = [];
  const discountByVat = new Map<BillingoVat, number>();

  for (const line of order.line_items) {
    const label = `Tétel #${line.id}`;
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw mappingFailed(`${label}: érvénytelen mennyiség`);
    }
    const vat = resolveVat(line.taxes, order.tax_lines, label);
    const grossBeforeDiscount = toCents(line.subtotal, line.subtotal_tax);
    const grossAfterDiscount = toCents(line.total, line.total_tax);
    const lineDiscount = grossBeforeDiscount - grossAfterDiscount;
    if (lineDiscount < 0) {
      throw mappingFailed(`${label}: a kedvezmény utáni ár nagyobb az eredetinél`);
    }
    discountByVat.set(vat, (discountByVat.get(vat) ?? 0) + lineDiscount);
    items.push({
      name: line.name,
      unit_price: fromCents(Math.round(grossBeforeDiscount / line.quantity)),
      unit_price_type: "gross",
      quantity: line.quantity,
      unit: ITEM_UNIT,
      vat,
    });
  }

  if (items.length === 0) {
    throw mappingFailed("A rendelésnek nincs terméktétele");
  }

  items.push(...mapDiscountItems(order, discountByVat));

  for (const shipping of order.shipping_lines) {
    const cents = toCents(shipping.total, shipping.total_tax);
    if (cents === 0) continue;
    items.push({
      name: shipping.method_title.trim() || DEFAULT_SHIPPING_NAME,
      unit_price: fromCents(cents),
      unit_price_type: "gross",
      quantity: 1,
      unit: SERVICE_UNIT,
      vat: resolveVat(shipping.taxes, order.tax_lines, `Szállítás #${shipping.id}`),
    });
  }

  for (const fee of order.fee_lines) {
    const cents = toCents(fee.total, fee.total_tax);
    if (cents === 0) continue;
    items.push({
      name: fee.name,
      unit_price: fromCents(cents),
      unit_price_type: "gross",
      quantity: 1,
      unit: SERVICE_UNIT,
      vat: resolveVat(fee.taxes, order.tax_lines, `Díj #${fee.id}`),
    });
  }

  const itemsCents = items.reduce(
    (sum, item) => sum + Math.round(item.unit_price * 100) * item.quantity,
    0,
  );
  if (Math.abs(itemsCents - toCents(order.total)) > ROUNDING_TOLERANCE_CENTS) {
    throw mappingFailed("A számlatételek összege nem egyezik a rendelés végösszegével");
  }

  return items;
}

/**
 * Woo REST v3 rendelés → Billingo partner és számla (`type: invoice`). Tiszta függvény: nem számol új üzleti
 * értéket, csak a Woo összegeit bontja számlatételekre, és fail-closed módon megáll, ha nem tud pontos számlát
 * előállítani (`INVOICE.MAPPING_FAILED`, kézi ellenőrzés).
 */
export function mapOrderToInvoiceDraft(
  order: RestOrder,
  options: InvoiceDraftOptions,
): InvoiceDraft {
  if (order.currency !== "HUF") {
    throw mappingFailed(`Nem támogatott pénznem: ${order.currency}`);
  }

  const paidDate = order.date_paid?.slice(0, 10);
  const fulfillmentDate =
    paidDate && /^\d{4}-\d{2}-\d{2}$/.test(paidDate) ? paidDate : options.today;
  const dueDate = fulfillmentDate > options.today ? fulfillmentDate : options.today;

  return {
    partner: mapPartner(order),
    document: {
      vendor_id: options.vendorId,
      block_id: options.blockId,
      type: "invoice",
      fulfillment_date: fulfillmentDate,
      due_date: dueDate,
      payment_method: mapPaymentMethod(order.payment_method),
      language: "hu",
      currency: "HUF",
      // TODO(KG-83): e-számla (`electronic: true`) könyvelői döntés után; addig a Billingo alapértéke.
      electronic: false,
      paid: order.date_paid !== null,
      items: mapItems(order),
      settings: {
        order_number: order.number || String(order.id),
      },
    },
  };
}
