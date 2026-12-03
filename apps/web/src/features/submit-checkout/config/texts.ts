import type { ReturnedPaymentErrorCode } from "@/entities/order";

import type { PaymentGatewayId } from "../model/checkout-schema";

export const checkoutTexts = {
  pageTitle: "Pénztár",
  pageSubtitle: "Add meg a szállítási és számlázási adataidat, majd válassz fizetési módot.",
  emptyCartTitle: "A kosarad jelenleg üres",
  emptyCartDescription: "Tegyél legalább egy terméket a kosárba a rendelés leadásához.",
  emptyCartCta: "Vissza a termékekhez",
  contactSectionTitle: "Kapcsolat és számlázási adatok",
  shippingSectionTitle: "Szállítási cím",
  sameAsBillingLabel: "A szállítási cím megegyezik a számlázási címmel",
  companySectionLabel: "Céges számlát kérek",
  companyNameLabel: "Cégnév",
  taxNumberLabel: "Adószám (pl. 12345678-2-42)",
  customerNoteLabel: "Megjegyzés a rendeléshez (opcionális)",
  paymentSectionTitle: "Fizetési mód",
  noPaymentMethodsError: "Jelenleg nincs elérhető fizetési mód. Kérjük, próbáld meg később.",
  fixHighlightedFieldsError: "Kérjük, javítsd a megjelölt mezőket.",
  stripeCardValidationError: "A kártyaadatok ellenőrzése sikertelen.",
  stripeNotReadyError:
    "A kártyás fizetés még nem érhető el. Kérjük, várj egy pillanatot, vagy válassz másik fizetési módot.",
  stripe3dsError: "A 3D Secure hitelesítés sikertelen volt.",
  stripeNotConfiguredNote:
    "A Stripe kártyás fizetés tesztkulcsa még nincs beállítva ebben a környezetben; a többi fizetési mód választható vagy tesztelhető.",
  stripeCardLabel: "Bankkártyás fizetés (Stripe)",
  stripeCardHint:
    "A kártyaadatok közvetlenül a Stripe biztonságos felületén kerülnek feldolgozásra (PCI DSS).",
  simplepayNoticeTitle: "SimplePay adattovábbítási nyilatkozat",
  simplepayLogoAlt: "OTP SimplePay online bankkártyás fizetés",
  simplepayNoticeBody:
    "Tudomásul veszem, hogy a rendelés leadásával a számlázási adataim továbbításra kerülnek az OTP Mobil Kft. (SimplePay) részére a fizetés lebonyolítása céljából.",
  simplepayInfoUrl: "https://simplepay.hu/vasarlo-aff",
  simplepayInfoLabel: "SimplePay vásárlói tájékoztató",
  legalSectionTitle: "Jogi nyilatkozatok",
  acceptTermsLabel:
    "Elolvastam és elfogadom az Általános Szerződési Feltételeket és az Adatkezelési tájékoztatót.",
  acceptPaymentObligationLabel:
    "Tudomásul veszem, hogy a rendelés leadása fizetési kötelezettséggel jár.",
  submitButton: "Rendelés leadása és fizetés",
  submittingButton: "Feldolgozás...",
  summaryTitle: "Rendelés összesítése",
  itemsSubtotalLabel: "Termékek összesen",
  discountLabel: "Kedvezmény",
  shippingLabel: "Szállítás",
  freeShippingValue: "Ingyenes",
  totalLabel: "Végösszeg",
  returnedErrorBannerTitle: "A fizetés nem fejeződött be",
  returnedErrors: {
    cancelled:
      "A fizetési folyamatot megszakítottad. Választhatsz másik fizetési módot vagy újrapróbálhatod.",
    timeout: "A fizetési időablak lejárt. Kérjük, próbáld meg újra.",
    declined:
      "A fizetés elutasításra került. Kérjük, ellenőrizd a kártyaadatokat vagy válassz másik fizetési módot.",
    failed: "A fizetés során hiba történt. Kérjük, próbáld meg újra.",
  } satisfies Record<ReturnedPaymentErrorCode, string>,
  transactionIdLabel: "Tranzakció azonosító",
  gatewayLabels: {
    stripe: {
      title: "Bankkártya (Stripe)",
      description: "Gyors kártyás fizetés Apple Pay / Google Pay és 3D Secure támogatással.",
    },
    barion: {
      title: "Barion",
      description: "Fizetés bankkártyával vagy Barion tárcával a Barion biztonságos oldalán.",
    },
    simplepay: {
      title: "OTP SimplePay",
      description: "Online bankkártyás fizetés az OTP SimplePay rendszerén keresztül.",
    },
  } satisfies Record<PaymentGatewayId, { title: string; description: string }>,
  fields: {
    lastName: "Vezetéknév",
    firstName: "Keresztnév",
    email: "Email-cím",
    phone: "Telefonszám",
    postcode: "Irányítószám",
    city: "Város",
    address1: "Utca, házszám, emelet/ajtó",
    address2: "További címadat (opcionális)",
  },
} as const;
