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
  /** A kiállítás napja Europe/Budapest szerint (`YYYY-MM-DD`). */
  today: string;
};

/** `kg-headless` HPOS-mezők (`class-kg-checkout-fields.php`); az `_billing_is_company` mindig `yes` vagy `no`. */
export const COMPANY_META = {
  isCompany: "_billing_is_company",
  companyName: "_billing_company_name",
  taxNumber: "_billing_tax_number",
} as const;

const ITEM_UNIT = "db";
const SERVICE_UNIT = "alkalom";
const DEFAULT_SHIPPING_NAME = "Szállítási díj";
const DISCOUNT_NAME = "Kedvezmény";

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

/** `YYYY-MM-DD` Europe/Budapest időzónában. */
export function toBudapestDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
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

/**
 * HUF-számlán minden bruttó összeg egész forint (a bolt bruttó, egész forintos árakkal dolgozik). Tört forintos
 * összeget nem kerekítünk csendben: a tételek összegének pontosan a fizetett végösszegnek kell lennie.
 */
function toWholeForints(cents: number, label: string): number {
  if (cents % 100 !== 0) {
    throw mappingFailed(`${label}: tört forintos összeg`);
  }
  return cents / 100;
}

/** A rendelés végösszege egész forintban (a számla végösszegével való összevetéshez is). */
export function orderTotalForints(order: RestOrder): number {
  return toWholeForints(toCents(order.total), "Végösszeg");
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

/** Magyar adószám `12345678-1-23` alakra; a kg-headless 11 számjegyet is elfogad. */
function normalizeTaxNumber(raw: string): string {
  const compact = raw.replace(/\s+/g, "");
  if (/^\d{8}-\d-\d{2}$/.test(compact)) return compact;
  if (/^\d{11}$/.test(compact)) {
    return `${compact.slice(0, 8)}-${compact.slice(8, 9)}-${compact.slice(9)}`;
  }
  throw mappingFailed("Érvénytelen formátumú adószám");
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

  // Fail-closed: a kg-headless minden checkouton `yes`/`no`-t ír; hiánya nem jelenthet csendben magánszemélyt.
  const isCompany = readMetaString(order.meta_data, COMPANY_META.isCompany);
  if (isCompany !== "yes" && isCompany !== "no") {
    throw mappingFailed("Hiányzó vagy ismeretlen _billing_is_company érték");
  }

  if (isCompany === "yes") {
    const companyName = readMetaString(order.meta_data, COMPANY_META.companyName);
    const taxNumber = readMetaString(order.meta_data, COMPANY_META.taxNumber);
    if (!companyName || !taxNumber) {
      throw mappingFailed("Céges rendelésnél hiányzik a cégnév vagy az adószám");
    }
    return {
      name: companyName,
      address,
      emails,
      taxcode: normalizeTaxNumber(taxNumber),
      tax_type: "HAS_TAX_NUMBER",
    };
  }

  if (billing.company.trim()) {
    throw mappingFailed("Cégnév szerepel a számlázási címben, de a rendelés nem céges");
  }
  // Magyar névsorrend: vezetéknév (`last_name`) + keresztnév (`first_name`).
  const name = [billing.last_name.trim(), billing.first_name.trim()].filter(Boolean).join(" ");
  if (!name) {
    throw mappingFailed("Hiányzó vásárlónév");
  }
  return { name, address, emails, tax_type: "NO_TAX_NUMBER" };
}

function item(
  name: string,
  unitPrice: number,
  quantity: number,
  unit: string,
  vat: BillingoVat,
): BillingoDocumentItemInput {
  return { name, unit_price: unitPrice, unit_price_type: "gross", quantity, unit, vat };
}

/**
 * Egy terméksor bruttó összegét egész forintos egységárakra bontja, maradék nélkül: ha nem osztható a
 * darabszámmal, a maradék darabok 1 Ft-tal drágábbak (pl. 1270 Ft / 7 db → 3 × 182 + 4 × 181).
 */
function splitLineItem(
  name: string,
  totalForints: number,
  quantity: number,
  vat: BillingoVat,
): BillingoDocumentItemInput[] {
  const base = Math.floor(totalForints / quantity);
  const remainder = totalForints - base * quantity;
  if (remainder === 0) return [item(name, base, quantity, ITEM_UNIT, vat)];
  return [
    item(name, base + 1, remainder, ITEM_UNIT, vat),
    item(name, base, quantity - remainder, ITEM_UNIT, vat),
  ];
}

/**
 * A kedvezményt negatív tételként adjuk át (NAV), a tételsorok kedvezmény előtti bruttó áron szerepelnek.
 * A kedvezmény ÁFA-kulcsonként a Woo sorszintű `subtotal - total` különbségéből adódik, és pontosan egyeznie
 * kell a `coupon_lines` összegével. Egyetlen ÁFA-kulcsnál kuponónként egy sor, több kulcsnál kulcsonként egy sor.
 */
function mapDiscountItems(
  order: RestOrder,
  discountByVat: ReadonlyMap<BillingoVat, number>,
): BillingoDocumentItemInput[] {
  const discountForints = [...discountByVat.values()].reduce((sum, value) => sum + value, 0);
  const coupons = order.coupon_lines.map((coupon) => ({
    code: coupon.code,
    forints: toWholeForints(toCents(coupon.discount, coupon.discount_tax), `Kupon #${coupon.id}`),
  }));
  const couponForints = coupons.reduce((sum, coupon) => sum + coupon.forints, 0);

  if (discountForints !== couponForints) {
    throw mappingFailed("A tételsorok kedvezménye nem egyezik a kuponok összegével");
  }
  if (discountForints === 0) return [];

  const buckets = [...discountByVat.entries()].filter(([, value]) => value !== 0);
  if (buckets.length === 1) {
    const [vat] = buckets[0]!;
    return coupons
      .filter((coupon) => coupon.forints > 0)
      .map((coupon) =>
        item(`${DISCOUNT_NAME} (${coupon.code})`, -coupon.forints, 1, SERVICE_UNIT, vat),
      );
  }

  const codes = coupons.map((coupon) => coupon.code).join(", ");
  return buckets.map(([vat, value]) =>
    item(`${DISCOUNT_NAME} (${codes}) - ${vat}`, -value, 1, SERVICE_UNIT, vat),
  );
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
    const beforeDiscount = toWholeForints(toCents(line.subtotal, line.subtotal_tax), label);
    const afterDiscount = toWholeForints(toCents(line.total, line.total_tax), label);
    const lineDiscount = beforeDiscount - afterDiscount;
    if (lineDiscount < 0) {
      throw mappingFailed(`${label}: a kedvezmény utáni ár nagyobb az eredetinél`);
    }
    discountByVat.set(vat, (discountByVat.get(vat) ?? 0) + lineDiscount);
    items.push(...splitLineItem(line.name, beforeDiscount, line.quantity, vat));
  }

  if (items.length === 0) {
    throw mappingFailed("A rendelésnek nincs terméktétele");
  }

  items.push(...mapDiscountItems(order, discountByVat));

  for (const shipping of order.shipping_lines) {
    const label = `Szállítás #${shipping.id}`;
    const forints = toWholeForints(toCents(shipping.total, shipping.total_tax), label);
    if (forints === 0) continue;
    const vat = resolveVat(shipping.taxes, order.tax_lines, label);
    items.push(
      item(shipping.method_title.trim() || DEFAULT_SHIPPING_NAME, forints, 1, SERVICE_UNIT, vat),
    );
  }

  for (const fee of order.fee_lines) {
    const label = `Díj #${fee.id}`;
    const forints = toWholeForints(toCents(fee.total, fee.total_tax), label);
    if (forints === 0) continue;
    items.push(
      item(fee.name, forints, 1, SERVICE_UNIT, resolveVat(fee.taxes, order.tax_lines, label)),
    );
  }

  const itemsForints = items.reduce((sum, entry) => sum + entry.unit_price * entry.quantity, 0);
  if (itemsForints !== orderTotalForints(order)) {
    throw mappingFailed("A számlatételek összege nem egyezik a rendelés végösszegével");
  }

  return items;
}

/** A teljesítés napja: a fizetés napja Europe/Budapest szerint (`date_paid_gmt`), ennek hiányában a mai nap. */
function resolveFulfillmentDate(order: RestOrder, today: string): string {
  if (order.date_paid_gmt) {
    const paidAt = new Date(`${order.date_paid_gmt.replace(" ", "T")}Z`);
    if (!Number.isNaN(paidAt.getTime())) return toBudapestDate(paidAt);
  }
  const localDate = order.date_paid?.slice(0, 10);
  return localDate && /^\d{4}-\d{2}-\d{2}$/.test(localDate) ? localDate : today;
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

  const fulfillmentDate = resolveFulfillmentDate(order, options.today);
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
        // A tételek egész forintosak és pontosan a fizetett végösszeget adják: a Billingo ne kerekítsen.
        round: "none",
      },
    },
  };
}
