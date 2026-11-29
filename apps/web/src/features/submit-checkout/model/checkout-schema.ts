import { z } from "zod";

export const HUNGARIAN_TAX_NUMBER_PATTERN = /^(\d{8}-[1-5]-\d{2}|\d{11})$/;

export const checkoutAddressFormSchema = z.object({
  firstName: z.string().trim().min(1, "A keresztnév megadása kötelező.").max(100),
  lastName: z.string().trim().min(1, "A vezetéknév megadása kötelező.").max(100),
  email: z.string().trim().email("Érvényes email-címet adj meg.").max(254).optional(),
  phone: z.string().trim().min(6, "A telefonszám megadása kötelező.").max(32),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "Érvénytelen országkód.")
    .default("HU"),
  postcode: z.string().trim().min(2, "Az irányítószám megadása kötelező.").max(16),
  city: z.string().trim().min(1, "A város megadása kötelező.").max(120),
  address1: z.string().trim().min(3, "Az utca és házszám megadása kötelező.").max(200),
  address2: z.string().trim().max(200).optional().default(""),
});

export const paymentGatewaySchema = z.enum(["stripe", "barion", "simplepay"]);

export type PaymentGatewayId = z.infer<typeof paymentGatewaySchema>;

export const checkoutSubmitSchema = z
  .object({
    billingAddress: checkoutAddressFormSchema.extend({
      email: z.string().trim().email("Érvényes email-címet adj meg.").max(254),
    }),
    sameAsBilling: z.boolean().default(true),
    shippingAddress: checkoutAddressFormSchema.optional(),
    isCompany: z.boolean().default(false),
    companyName: z.string().trim().max(200).optional().default(""),
    taxNumber: z.string().trim().max(32).optional().default(""),
    paymentMethod: paymentGatewaySchema,
    paymentData: z
      .array(
        z.object({
          key: z.string().trim().min(1).max(120),
          value: z.union([z.string().max(1024), z.boolean()]),
        }),
      )
      .max(10)
      .optional(),
    customerNote: z.string().trim().max(500).optional().default(""),
    acceptTerms: z.boolean(),
    acceptPaymentObligation: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (!data.acceptTerms) {
      ctx.addIssue({
        code: "custom",
        path: ["acceptTerms"],
        message: "Az ÁSZF és az adatkezelési tájékoztató elfogadása kötelező.",
      });
    }
    if (!data.acceptPaymentObligation) {
      ctx.addIssue({
        code: "custom",
        path: ["acceptPaymentObligation"],
        message: "A fizetési kötelezettség tudomásulvétele kötelező.",
      });
    }
    if (!data.sameAsBilling && !data.shippingAddress) {
      ctx.addIssue({
        code: "custom",
        path: ["shippingAddress", "address1"],
        message: "Eltérő szállítási cím esetén a szállítási adatok megadása kötelező.",
      });
    }
    if (data.isCompany) {
      if (!data.companyName.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["companyName"],
          message: "Céges számla esetén a cégnév megadása kötelező.",
        });
      }
      const trimmedTax = data.taxNumber.trim();
      if (!trimmedTax) {
        ctx.addIssue({
          code: "custom",
          path: ["taxNumber"],
          message: "Céges számla esetén az adószám megadása kötelező.",
        });
      } else if (!HUNGARIAN_TAX_NUMBER_PATTERN.test(trimmedTax)) {
        ctx.addIssue({
          code: "custom",
          path: ["taxNumber"],
          message: "Érvénytelen magyar adószám (pl. 12345678-2-42 vagy 11 számjegy).",
        });
      }
    }
  })
  .transform((data) => ({
    ...data,
    acceptTerms: true as const,
    acceptPaymentObligation: true as const,
  }));

export type CheckoutSubmitInput = z.infer<typeof checkoutSubmitSchema>;
export type CheckoutFieldErrors = Record<string, string>;
