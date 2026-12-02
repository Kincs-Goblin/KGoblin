/**
 * Billingo API v3 port (ADR-0015). A típusok a hivatalos OpenAPI-leírásból (SwaggerHub `Billingo/Billingo`
 * 3.0.14, `DocumentInsert`, `DocumentProductData`, `Partner`, `Address`, `Vat`, `PaymentMethod`) származnak,
 * csak a számlakiállításhoz szükséges részhalmazzal. Az adapter: `adapters/billingo/client.ts`.
 */

/** A `Vat` enum százalékos értékei (a mentességi kódok, pl. `AAM`, `TAM` automatikusan nem képezhetők). */
export const BILLINGO_PERCENT_VAT_RATES = [
  "0%",
  "1%",
  "2%",
  "3%",
  "4%",
  "5%",
  "5,5%",
  "6%",
  "7%",
  "7,7%",
  "8%",
  "9%",
  "9,5%",
  "10%",
  "11%",
  "12%",
  "13%",
  "14%",
  "15%",
  "16%",
  "17%",
  "18%",
  "19%",
  "20%",
  "21%",
  "22%",
  "23%",
  "24%",
  "25%",
  "26%",
  "27%",
] as const;

export type BillingoVat = (typeof BILLINGO_PERCENT_VAT_RATES)[number];

/** A `PaymentMethod` enum azon értékei, amelyekre a Woo fizetési módjait képezzük. */
export type BillingoPaymentMethod =
  "barion" | "online_bankcard" | "wire_transfer" | "cash_on_delivery" | "other";

export type BillingoPartnerInput = {
  name: string;
  address: {
    country_code: string;
    post_code: string;
    city: string;
    address: string;
  };
  emails: string[];
  taxcode?: string;
  tax_type: "HAS_TAX_NUMBER" | "NO_TAX_NUMBER";
};

export type BillingoDocumentItemInput = {
  name: string;
  unit_price: number;
  unit_price_type: "gross";
  quantity: number;
  unit: string;
  vat: BillingoVat;
};

export type BillingoDocumentInput = {
  vendor_id: string;
  partner_id: number;
  block_id: number;
  type: "invoice";
  fulfillment_date: string;
  due_date: string;
  payment_method: BillingoPaymentMethod;
  language: "hu";
  currency: "HUF";
  electronic: boolean;
  paid: boolean;
  items: BillingoDocumentItemInput[];
  settings: {
    order_number: string;
    /** A `Round` enum (`five`, `none`, `one`, `ten`); a tételek pontos összegéhez `none`. */
    round: "none";
  };
};

export type BillingoDocument = {
  id: number;
  invoiceNumber: string;
  cancelled: boolean;
  /** A számla bruttó végösszege (`gross_total`); a séma nem kötelezőnek írja le. */
  grossTotal: number | undefined;
};

export type BillingoPort = {
  /** `GET /documents/vendor/{vendor_id}`; nem létező bizonylatnál `null`. */
  findDocumentByVendorId(vendorId: string): Promise<BillingoDocument | null>;
  /** `POST /partners` */
  createPartner(partner: BillingoPartnerInput): Promise<{ id: number }>;
  /** `POST /documents` */
  createDocument(document: BillingoDocumentInput): Promise<BillingoDocument>;
  /** `GET /documents/{id}/public-url` */
  getPublicUrl(documentId: number): Promise<string>;
};
