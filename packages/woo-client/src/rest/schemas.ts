import { z } from "zod";

/**
 * WooCommerce REST API v3 sémák (`server-only`).
 */

export const restMetaDataSchema = z.object({
  id: z.number().int().optional(),
  key: z.string(),
  value: z.unknown(),
});

export const restProductSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  slug: z.string(),
  type: z.string().default("simple"),
  status: z.string(),
  sku: z.string().default(""),
  price: z.string().default(""),
  regular_price: z.string().default(""),
  sale_price: z.string().default(""),
  manage_stock: z.boolean().default(false),
  stock_quantity: z.number().int().nullable().default(null),
  stock_status: z.string().default("instock"),
  categories: z.array(z.object({ id: z.number().int().positive(), slug: z.string() })).default([]),
  meta_data: z.array(restMetaDataSchema).default([]),
});

export const restProductListSchema = z.array(restProductSchema);

export const restProductCategorySchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  slug: z.string(),
  parent: z.number().int().nonnegative().default(0),
});

export const restProductCategoryListSchema = z.array(restProductCategorySchema);

export const restBatchErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  data: z
    .object({
      status: z.number().int().optional(),
    })
    .optional(),
});

export const restBatchProductItemSchema = z.union([
  restProductSchema,
  z.object({
    id: z.number().int().nonnegative(),
    error: restBatchErrorSchema,
  }),
]);

export const restProductBatchResponseSchema = z.object({
  create: z.array(restBatchProductItemSchema).default([]),
  update: z.array(restBatchProductItemSchema).default([]),
  delete: z.array(restBatchProductItemSchema).default([]),
});

/**
 * A rendelés pénzösszegei a REST v3-ban stringek (adó nélküli nettó értékek, az adó külön mezőben, legfeljebb
 * 6 tizedessel). Számlázás (KG-80) ezekből képzi a bruttó tételeket; a végösszeg forrása mindig a Woo.
 */
const restMoneySchema = z.string().default("0");

/** Tételsoronkénti adóbontás: `id` a `tax_lines[].rate_id`-re mutat. */
export const restOrderLineTaxSchema = z.object({
  id: z.number().int(),
  total: z.string().default(""),
  subtotal: z.string().default(""),
});

export const restOrderAddressSchema = z.object({
  first_name: z.string().default(""),
  last_name: z.string().default(""),
  company: z.string().default(""),
  address_1: z.string().default(""),
  address_2: z.string().default(""),
  city: z.string().default(""),
  state: z.string().default(""),
  postcode: z.string().default(""),
  country: z.string().default(""),
  email: z.string().nullable().default(""),
  phone: z.string().default(""),
});

export const restOrderLineItemSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  product_id: z.number().int().nonnegative().default(0),
  variation_id: z.number().int().nonnegative().default(0),
  quantity: z.number(),
  tax_class: z.string().default(""),
  /** Kedvezmény előtti nettó sorösszeg. */
  subtotal: restMoneySchema,
  subtotal_tax: restMoneySchema,
  /** Kedvezmény utáni nettó sorösszeg. */
  total: restMoneySchema,
  total_tax: restMoneySchema,
  taxes: z.array(restOrderLineTaxSchema).default([]),
  sku: z.string().nullable().default(""),
  meta_data: z.array(restMetaDataSchema).default([]),
});

export const restOrderCouponLineSchema = z.object({
  id: z.number().int().positive(),
  code: z.string(),
  /** A kupon nettó kedvezménye (adó nélkül). */
  discount: restMoneySchema,
  discount_tax: restMoneySchema,
});

export const restOrderShippingLineSchema = z.object({
  id: z.number().int().positive(),
  method_title: z.string().default(""),
  method_id: z.string().default(""),
  total: restMoneySchema,
  total_tax: restMoneySchema,
  taxes: z.array(restOrderLineTaxSchema).default([]),
});

export const restOrderFeeLineSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  tax_class: z.string().default(""),
  tax_status: z.string().default("taxable"),
  total: restMoneySchema,
  total_tax: restMoneySchema,
  taxes: z.array(restOrderLineTaxSchema).default([]),
});

export const restOrderTaxLineSchema = z.object({
  id: z.number().int().positive(),
  rate_id: z.number().int(),
  rate_code: z.string().default(""),
  label: z.string().default(""),
  compound: z.boolean().default(false),
  tax_total: restMoneySchema,
  shipping_tax_total: restMoneySchema,
  /** WooCommerce 5.7+; hiányában az ÁFA-kulcs nem határozható meg. */
  rate_percent: z.number().nonnegative().optional(),
});

export const restOrderSchema = z.object({
  id: z.number().int().positive(),
  number: z.string().default(""),
  order_key: z.string().default(""),
  status: z.string(),
  currency: z.string().length(3),
  prices_include_tax: z.boolean().default(false),
  /** A bolt időzónájában (`YYYY-MM-DDTHH:mm:ss`), fizetés előtt `null`. */
  date_paid: z.string().nullable().default(null),
  /** UTC-ben (`YYYY-MM-DDTHH:mm:ss`, zóna nélkül), fizetés előtt `null`. */
  date_paid_gmt: z.string().nullable().default(null),
  discount_total: restMoneySchema,
  discount_tax: restMoneySchema,
  shipping_total: restMoneySchema,
  shipping_tax: restMoneySchema,
  total: z.string(),
  total_tax: restMoneySchema,
  customer_id: z.number().int().nonnegative().default(0),
  billing: restOrderAddressSchema.optional(),
  /** A rendelés-visszaigazoló email (KG-86) szállítási címe; a Woo-ban nincs email mezője (az itt üres marad). */
  shipping: restOrderAddressSchema.optional(),
  payment_method: z.string().default(""),
  /** A fizetési mód vásárlónak mutatott neve (pl. „Bankkártya”); az email-visszaigazolás (KG-86) mutatja. */
  payment_method_title: z.string().default(""),
  transaction_id: z.string().default(""),
  line_items: z.array(restOrderLineItemSchema).default([]),
  tax_lines: z.array(restOrderTaxLineSchema).default([]),
  shipping_lines: z.array(restOrderShippingLineSchema).default([]),
  fee_lines: z.array(restOrderFeeLineSchema).default([]),
  coupon_lines: z.array(restOrderCouponLineSchema).default([]),
  meta_data: z.array(restMetaDataSchema).default([]),
});

export const restOrderNoteSchema = z.object({
  id: z.number().int().positive(),
  note: z.string(),
  customer_note: z.boolean().default(false),
  date_created: z.string().default(""),
});

export type RestMetaData = z.infer<typeof restMetaDataSchema>;
export type RestProduct = z.infer<typeof restProductSchema>;
export type RestProductCategory = z.infer<typeof restProductCategorySchema>;
export type RestBatchError = z.infer<typeof restBatchErrorSchema>;
export type RestBatchProductItem = z.infer<typeof restBatchProductItemSchema>;
export type RestProductBatchResponse = z.infer<typeof restProductBatchResponseSchema>;
export type RestOrder = z.infer<typeof restOrderSchema>;
export type RestOrderAddress = z.infer<typeof restOrderAddressSchema>;
export type RestOrderLineTax = z.infer<typeof restOrderLineTaxSchema>;
export type RestOrderLineItem = z.infer<typeof restOrderLineItemSchema>;
export type RestOrderCouponLine = z.infer<typeof restOrderCouponLineSchema>;
export type RestOrderShippingLine = z.infer<typeof restOrderShippingLineSchema>;
export type RestOrderFeeLine = z.infer<typeof restOrderFeeLineSchema>;
export type RestOrderTaxLine = z.infer<typeof restOrderTaxLineSchema>;
export type RestOrderNote = z.infer<typeof restOrderNoteSchema>;

/**
 * Rendelés-továbbítás (`forward-order`, KG-73): a beszállítónak szükséges szállítási cím és tételek. Külön séma, hogy
 * a többi rendelés-olvasó (pl. számlázás) a saját mezőit validálja; a többi PII-mezőt a Zod `strip` eldobja.
 */
export const restFulfillmentAddressSchema = z.object({
  first_name: z.string().default(""),
  last_name: z.string().default(""),
  company: z.string().default(""),
  address_1: z.string().default(""),
  address_2: z.string().default(""),
  city: z.string().default(""),
  postcode: z.string().default(""),
  country: z.string().default(""),
  /** A szállítási telefonszám WooCommerce 5.6 óta létezik; hiányában a számlázási telefonszám a tartalék. */
  phone: z.string().nullable().default(""),
});

/** A tétel SKU-ja csak tartalék: a beszállítói SKU a termék `_kg_supplier_sku` metájából jön (KG-70). */
export const restFulfillmentLineItemSchema = restOrderLineItemSchema.pick({
  id: true,
  product_id: true,
  variation_id: true,
  quantity: true,
  sku: true,
});

/**
 * Csak a továbbításhoz kellő mezők (legkisebb adat): a számlázás (KG-80) tétel- és adómezői itt nem kötelezők, és az
 * `order_key` (a vendég rendelés-oldal hozzáférési kulcsa) sem kerül bele.
 */
export const restFulfillmentOrderSchema = restOrderSchema
  .pick({
    id: true,
    status: true,
    meta_data: true,
  })
  .extend({
    shipping: restFulfillmentAddressSchema.optional(),
    billing: z.object({ phone: z.string().nullable().default("") }).optional(),
    line_items: z.array(restFulfillmentLineItemSchema).default([]),
  });

export type RestFulfillmentAddress = z.infer<typeof restFulfillmentAddressSchema>;
export type RestFulfillmentLineItem = z.infer<typeof restFulfillmentLineItemSchema>;
export type RestFulfillmentOrder = z.infer<typeof restFulfillmentOrderSchema>;
