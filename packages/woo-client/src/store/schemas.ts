import { z } from "zod";

/**
 * Store API-sémák. Csak a használt mezők; az ismeretlen mezőket a Zod alapból elhagyja (strip).
 * Hiányzó kötelező mező: `WOO.CONTRACT_MISMATCH`.
 */

/** Az árak minor unitban, stringként jönnek (pl. "16990" HUF-nál 0 tizedessel). */
const minorAmount = z.string().regex(/^\d+$/);
const signedMinorAmount = z.string().regex(/^-?\d+$/);

export const priceSchema = z.object({
  price: minorAmount,
  regular_price: minorAmount,
  sale_price: minorAmount,
  currency_code: z.string().length(3),
  currency_minor_unit: z.number().int().min(0),
});

export const imageSchema = z.object({
  id: z.number(),
  src: z.string().url(),
  thumbnail: z.string().url().optional(),
  alt: z.string().default(""),
  name: z.string().default(""),
});

export const termSchema = z.object({
  id: z.number(),
  name: z.string(),
  slug: z.string(),
});

export const productAttributeTermRefSchema = z.object({
  id: z.number(),
  name: z.string(),
  slug: z.string(),
});

export const productAttributeSchema = z.object({
  id: z.number(),
  name: z.string(),
  taxonomy: z
    .string()
    .nullable()
    .transform((val) => val ?? "")
    .default(""),
  has_variations: z.boolean().default(false),
  terms: z.array(productAttributeTermRefSchema).default([]),
});

export const kgHeadlessVariationAttributeSchema = z.object({
  name: z.string(),
  taxonomy: z
    .string()
    .nullable()
    .transform((val) => val ?? "")
    .default(""),
  value: z.string(),
  slug: z.string(),
});

export const kgHeadlessVariationSchema = z.object({
  id: z.number().int().positive(),
  sku: z.string().default(""),
  attributes: z.array(kgHeadlessVariationAttributeSchema).default([]),
  prices: priceSchema,
  on_sale: z.boolean(),
  lowest_price_30_days: z.number().int().nonnegative().nullable(),
  is_in_stock: z.boolean(),
  is_on_backorder: z.boolean().default(false),
  is_purchasable: z.boolean().default(true),
  low_stock_remaining: z.number().int().nullable(),
  delivery_time: z.string().nullable().default(null),
  image: imageSchema.nullable().default(null),
});

/** A saját `kg-headless` plugin Store API-kiterjesztése; régebbi backendnél hiányozhat. */
export const kgHeadlessExtensionSchema = z
  .object({
    lowest_price_30_days: z.number().int().nonnegative().nullable(),
    is_on_sale: z.boolean(),
    currency_minor_unit: z.number().int().min(0).optional(),
    delivery_time: z.string().nullable().optional(),
    variations: z.array(kgHeadlessVariationSchema).default([]),
    gtin: z.string().nullable().optional(),
    date_modified_gmt: z.string().nullable().optional(),
  })
  .partial();

export const slugRedirectSchema = z.object({
  found: z.boolean(),
  type: z.enum(["product"]),
  from: z.string(),
  to: z.string().nullable(),
  status: z.literal(301).nullable(),
});

export type SlugRedirectResult = z.infer<typeof slugRedirectSchema>;

export const stockAvailabilitySchema = z.object({
  text: z.string().default(""),
  class: z.string().default(""),
});

export const productSchema = z.object({
  id: z.number(),
  name: z.string(),
  slug: z.string(),
  type: z.string().default("simple"),
  sku: z.string().default(""),
  short_description: z.string().default(""),
  description: z.string().default(""),
  on_sale: z.boolean(),
  prices: priceSchema,
  images: z.array(imageSchema),
  categories: z.array(termSchema),
  tags: z.array(termSchema),
  attributes: z.array(productAttributeSchema).default([]),
  is_purchasable: z.boolean(),
  is_in_stock: z.boolean(),
  is_on_backorder: z.boolean().default(false),
  low_stock_remaining: z.number().int().nullable(),
  stock_availability: stockAvailabilitySchema.optional(),
  average_rating: z.string().default("0"),
  review_count: z.number().int().nonnegative().default(0),
  extensions: z
    .object({
      kg_headless: kgHeadlessExtensionSchema.optional(),
    })
    .default({}),
});

export const productListSchema = z.array(productSchema);

export const categorySchema = z.object({
  id: z.number(),
  name: z.string(),
  slug: z.string(),
  description: z.string().default(""),
  parent: z.number(),
  count: z.number().int(),
  image: imageSchema.nullable(),
});

export const categoryListSchema = z.array(categorySchema);

export const attributeSchema = z.object({
  id: z.number(),
  name: z.string(),
  taxonomy: z.string().default(""),
  slug: z.string().optional(),
  type: z.string().default("select"),
  order: z.string().default("menu_order"),
  has_archives: z.boolean().default(false),
});

export const attributeListSchema = z.array(attributeSchema);

export const attributeTermSchema = z.object({
  id: z.number(),
  name: z.string(),
  slug: z.string(),
  description: z.string().default(""),
  menu_order: z.number().int().default(0),
  count: z.number().int().default(0),
});

export const attributeTermListSchema = z.array(attributeTermSchema);

export const cartItemVariationSchema = z.object({
  attribute: z.string(),
  value: z.string(),
});

export const cartItemTotalsSchema = z.object({
  line_subtotal: signedMinorAmount,
  line_subtotal_tax: signedMinorAmount,
  line_total: signedMinorAmount,
  line_total_tax: signedMinorAmount,
  currency_code: z.string().length(3),
  currency_minor_unit: z.number().int().min(0),
});

export const cartItemSchema = z.object({
  key: z.string().min(1),
  id: z.number().int().positive(),
  quantity: z.number().int().min(0),
  name: z.string(),
  slug: z.string().default(""),
  sku: z.string().default(""),
  short_description: z.string().default(""),
  prices: priceSchema,
  totals: cartItemTotalsSchema,
  images: z.array(imageSchema).default([]),
  variation: z.array(cartItemVariationSchema).default([]),
});

export const cartCouponTotalsSchema = z.object({
  total_discount: signedMinorAmount,
  total_discount_tax: signedMinorAmount,
  currency_code: z.string().length(3),
  currency_minor_unit: z.number().int().min(0),
});

export const cartCouponSchema = z.object({
  code: z.string().min(1),
  discount_type: z.string().default(""),
  totals: cartCouponTotalsSchema,
});

export const cartTotalsSchema = z.object({
  total_items: signedMinorAmount,
  total_items_tax: signedMinorAmount,
  total_fees: signedMinorAmount,
  total_fees_tax: signedMinorAmount,
  total_discount: signedMinorAmount,
  total_discount_tax: signedMinorAmount,
  total_shipping: signedMinorAmount.nullable(),
  total_shipping_tax: signedMinorAmount.nullable(),
  total_price: signedMinorAmount,
  total_tax: signedMinorAmount,
  currency_code: z.string().length(3),
  currency_minor_unit: z.number().int().min(0),
});

export const shippingRateSchema = z.object({
  rate_id: z.string().min(1),
  name: z.string(),
  description: z.string().default(""),
  delivery_time: z.string().default(""),
  price: signedMinorAmount,
  taxes: signedMinorAmount,
  method_id: z.string(),
  instance_id: z.number().int().default(0),
  selected: z.boolean(),
  currency_code: z.string().length(3),
  currency_minor_unit: z.number().int().min(0),
});

export const shippingPackageSchema = z.object({
  package_id: z.number().int(),
  name: z.string(),
  shipping_rates: z.array(shippingRateSchema),
});

export const cartErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
});

export const storeAddressSchema = z.object({
  first_name: z.string().default(""),
  last_name: z.string().default(""),
  company: z.string().default(""),
  address_1: z.string().default(""),
  address_2: z.string().default(""),
  city: z.string().default(""),
  state: z.string().default(""),
  postcode: z.string().default(""),
  country: z.string().default(""),
  email: z.string().default(""),
  phone: z.string().default(""),
});

export const cartSchema = z.object({
  coupons: z.array(cartCouponSchema),
  shipping_rates: z.array(shippingPackageSchema),
  shipping_address: storeAddressSchema.optional(),
  billing_address: storeAddressSchema.optional(),
  items: z.array(cartItemSchema),
  items_count: z.number().int().min(0),
  items_weight: z.number().default(0),
  needs_payment: z.boolean(),
  needs_shipping: z.boolean(),
  totals: cartTotalsSchema,
  payment_methods: z.array(z.string()).default([]),
  errors: z.array(cartErrorSchema).default([]),
});

export const paymentDetailSchema = z.object({
  key: z.string(),
  value: z.string(),
});

function isLocalhostHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.$/, "");
  return normalized === "localhost" || normalized.endsWith(".localhost");
}

function defaultAllowLocalHttp(): boolean {
  const appEnv = process.env.NEXT_PUBLIC_APP_ENV;
  if (appEnv) {
    return appEnv === "local";
  }
  return process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";
}

/**
 * Ellenőrzi, hogy a `payment_result.redirect_url` csak biztonságos protokollt használ-e:
 * élesben kizárólag `https:`; helyi/teszt környezetben a `http://localhost` és `http://*.localhost` is elfogadott.
 */
export function isSafeRedirectUrlProtocol(
  value: string,
  allowLocalHttp: boolean = defaultAllowLocalHttp(),
): boolean {
  if (value === "") return true;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  if (parsed.protocol === "https:") {
    return true;
  }
  if (allowLocalHttp && parsed.protocol === "http:" && isLocalhostHostname(parsed.hostname)) {
    return true;
  }
  return false;
}

/**
 * Stripe Legacy / UPE 3DS esetekben a Woo visszaküldhet relatív `#confirm-pi-…` fragment-URL-t.
 */
export function isSafeRedirectFragment(value: string): boolean {
  return value.startsWith("#") && value.length > 1 && !/[\s<>"]/.test(value);
}

/**
 * Ellenőrzi, hogy a `redirect_url` protokollja és hostja is szerepel-e a brand engedélyezett hostlistáján,
 * vagy relatív `#...` fragment-URL.
 */
export function isRedirectUrlAllowedForHosts(
  value: string,
  allowedHosts: readonly string[],
  options?: { allowLocalHttp?: boolean },
): boolean {
  if (value === "" || isSafeRedirectFragment(value)) return true;
  if (!isSafeRedirectUrlProtocol(value, options?.allowLocalHttp)) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  const hostname = parsed.hostname.trim().toLowerCase().replace(/\.$/, "");
  return allowedHosts.some((allowed) => {
    const normalizedAllowed = allowed.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
    return normalizedAllowed === hostname;
  });
}

export const paymentResultSchema = z.object({
  payment_status: z.enum(["success", "failure", "pending", "error", ""]),
  payment_details: z.array(paymentDetailSchema).default([]),
  redirect_url: z
    .string()
    .default("")
    .refine(
      (value) => isSafeRedirectUrlProtocol(value) || isSafeRedirectFragment(value),
      "A payment_result.redirect_url csak https (vagy helyi környezetben http://*.localhost) URL vagy relatív #fragment lehet.",
    ),
});

export const checkoutResponseSchema = z.object({
  order_id: z.number().int().nonnegative(),
  status: z.string(),
  order_key: z.string().default(""),
  order_number: z.string().optional(),
  customer_note: z.string().default(""),
  billing_address: storeAddressSchema,
  shipping_address: storeAddressSchema,
  payment_method: z.string(),
  payment_result: paymentResultSchema.nullable().optional(),
  extensions: z.record(z.string(), z.unknown()).default({}),
});

export const orderItemTotalsSchema = z.object({
  line_subtotal: signedMinorAmount.default("0"),
  line_total: signedMinorAmount.default("0"),
  currency_code: z.string().length(3),
  currency_minor_unit: z.number().int().min(0),
});

export const orderItemSchema = z.object({
  id: z.number().int().positive(),
  quantity: z.number().int().min(1),
  name: z.string(),
  sku: z.string().default(""),
  images: z.array(imageSchema).default([]),
  totals: orderItemTotalsSchema,
});

export const orderTotalsSchema = z.object({
  subtotal: signedMinorAmount.default("0"),
  total_items: signedMinorAmount.optional(),
  total_discount: signedMinorAmount.default("0"),
  total_shipping: signedMinorAmount
    .nullable()
    .optional()
    .transform((v) => v ?? "0"),
  total_fees: signedMinorAmount.default("0"),
  total_tax: signedMinorAmount.default("0"),
  total_price: signedMinorAmount,
  currency_code: z.string().length(3),
  currency_minor_unit: z.number().int().min(0),
});

export const orderSchema = z.object({
  id: z.number().int().positive(),
  status: z.string(),
  order_key: z.string().default(""),
  order_number: z.string().optional(),
  needs_payment: z.boolean().default(false),
  needs_shipping: z.boolean().default(false),
  payment_method: z.string().default(""),
  payment_method_title: z.string().default(""),
  billing_address: storeAddressSchema,
  shipping_address: storeAddressSchema,
  items: z.array(orderItemSchema).default([]),
  totals: orderTotalsSchema,
  errors: z.array(cartErrorSchema).default([]),
  extensions: z.record(z.string(), z.unknown()).default({}),
});

export const wooApiErrorBodySchema = z.object({
  code: z.string().optional(),
  message: z.string().optional(),
  data: z
    .object({
      status: z.number().optional(),
      params: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
});

export type StorePrice = z.infer<typeof priceSchema>;
export type StoreImage = z.infer<typeof imageSchema>;
export type StoreProductAttribute = z.infer<typeof productAttributeSchema>;
export type StoreProductVariationAttribute = z.infer<typeof kgHeadlessVariationAttributeSchema>;
export type StoreProductVariation = z.infer<typeof kgHeadlessVariationSchema>;
export type StoreKgHeadlessExtension = z.infer<typeof kgHeadlessExtensionSchema>;
export type StoreProduct = z.infer<typeof productSchema>;
export type StoreCategory = z.infer<typeof categorySchema>;
export type StoreAttribute = z.infer<typeof attributeSchema>;
export type StoreAttributeTerm = z.infer<typeof attributeTermSchema>;
export type StoreCartItem = z.infer<typeof cartItemSchema>;
export type StoreCartCoupon = z.infer<typeof cartCouponSchema>;
export type StoreShippingRate = z.infer<typeof shippingRateSchema>;
export type StoreShippingPackage = z.infer<typeof shippingPackageSchema>;
export type StoreCart = z.infer<typeof cartSchema>;
export type StoreAddress = z.infer<typeof storeAddressSchema>;
export type StoreCheckoutResponse = z.infer<typeof checkoutResponseSchema>;
export type StoreOrderItem = z.infer<typeof orderItemSchema>;
export type StoreOrder = z.infer<typeof orderSchema>;
