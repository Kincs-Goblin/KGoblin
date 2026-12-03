/**
 * Hibakód-katalógus (`DOMAIN.REASON`). A kód stabil szerződés, a szöveg változhat.
 * Új kód csak ide (és a jobs megfelelő katalógusába) kerülhet.
 */
export const errorCatalog = {
  "BRAND.UNKNOWN_HOST": {
    status: 404,
    retryable: false,
    message: "Ez a cím nem tartozik egyik boltunkhoz sem.",
  },
  "BRAND.UNKNOWN_ID": {
    status: 404,
    retryable: false,
    message: "Ismeretlen brand-azonosító.",
  },
  "WOO.UNAVAILABLE": {
    status: 503,
    retryable: true,
    message: "Az áruház most átmenetileg nem érhető el. Próbáld újra pár perc múlva.",
  },
  "WOO.CONTRACT_MISMATCH": {
    status: 502,
    retryable: true,
    message: "A termékadatok most nem tölthetők be. Már dolgozunk rajta.",
  },
  "WOO.INVALID_RESPONSE": {
    status: 502,
    retryable: true,
    message: "Érvénytelen válasz érkezett az áruházból. Már dolgozunk rajta.",
  },
  "CART.OUT_OF_STOCK": {
    status: 409,
    retryable: false,
    message: "A választott termék időközben elfogyott.",
  },
  "CART.INVALID_QUANTITY": {
    status: 400,
    retryable: false,
    message: "A megadott mennyiség nem érvényes.",
  },
  "CART.COUPON_INVALID": {
    status: 409,
    retryable: false,
    message: "A megadott kuponkód nem érvényes vagy már lejárt.",
  },
  "CART.SHIPPING_UNAVAILABLE": {
    status: 409,
    retryable: false,
    message: "A választott szállítási mód jelenleg nem érhető el ehhez a címhez.",
  },
  "CART.INVALID_INPUT": {
    status: 400,
    retryable: false,
    message: "Érvénytelen kosáradatok. Kérjük, ellenőrizd a megadott értékeket.",
  },
  "CART.RATE_LIMITED": {
    status: 429,
    retryable: true,
    message: "Túl sok kosárművelet rövid idő alatt. Próbáld újra pár másodperc múlva.",
  },
  "CART.SESSION_INVALID": {
    status: 401,
    retryable: false,
    message:
      "A kosár munkamenete lejárt, új kosarat indítottunk. Kérjük, próbáld újra a műveletet.",
  },
  "CHECKOUT.VALIDATION_FAILED": {
    status: 400,
    retryable: false,
    message: "Kérjük, ellenőrizd a megadott számlázási és szállítási adatokat.",
  },
  "CHECKOUT.PAYMENT_DECLINED": {
    status: 402,
    retryable: false,
    message: "A fizetés nem sikerült. Próbáld újra vagy válassz másik fizetési módot.",
  },
  "CHECKOUT.REDIRECT_NOT_ALLOWED": {
    status: 502,
    retryable: false,
    message: "A fizetési átirányítás célcíme nem engedélyezett.",
  },
  "CHECKOUT.IN_PROGRESS": {
    status: 409,
    retryable: false,
    message: "A fizetés feldolgozása már folyamatban van. Kérjük, várj egy pillanatot.",
  },
  "CHECKOUT.ORDER_ALREADY_PAID": {
    status: 409,
    retryable: false,
    message: "Ez a rendelés már ki van fizetve, vagy jelenleg nem igényel új fizetést.",
  },
  "CHECKOUT.TERMS_NOT_ACCEPTED": {
    status: 400,
    retryable: false,
    message: "A rendelés leadásához el kell fogadnod az ÁSZF-et és az adatkezelési tájékoztatót.",
  },
  "CHECKOUT.PAYMENT_OBLIGATION_NOT_ACCEPTED": {
    status: 400,
    retryable: false,
    message: "A rendelés leadásához el kell fogadnod a fizetési kötelezettséget.",
  },
  "CHECKOUT.INVALID_TAX_NUMBER": {
    status: 400,
    retryable: false,
    message: "Érvénytelen magyar adószám (elvárt formátum: 12345678-2-42 vagy 11 számjegy).",
  },
  "CHECKOUT.ORDER_NOT_FOUND": {
    status: 404,
    retryable: false,
    message: "A keresett rendelés nem található, vagy az adatok nem egyeznek.",
  },
  "WEBHOOK.INVALID_SIGNATURE": {
    status: 401,
    retryable: false,
    message: "Érvénytelen webhook aláírás.",
  },
  "WEBHOOK.INVALID_PAYLOAD": {
    status: 400,
    retryable: false,
    message: "Érvénytelen webhook payload.",
  },
  "WEBHOOK.UNSUPPORTED_TOPIC": {
    status: 400,
    retryable: false,
    message: "Nem támogatott webhook topic.",
  },
  "WEBHOOK.PAYLOAD_TOO_LARGE": {
    status: 413,
    retryable: false,
    message: "Túl nagy webhook kérés.",
  },
  "WEBHOOK.CONFIG_ERROR": {
    status: 500,
    retryable: false,
    message: "Webhook konfigurációs hiba.",
  },
  "SEARCH.UNAVAILABLE": {
    status: 503,
    retryable: true,
    message: "A keresés átmenetileg nem érhető el. Próbáld újra pár perc múlva.",
  },
  "SEARCH.INVALID_RESPONSE": {
    status: 502,
    retryable: true,
    message: "A keresési találatok most nem tölthetők be. Már dolgozunk rajta.",
  },
  "SEARCH.CONFIG_MISSING": {
    status: 500,
    retryable: false,
    message: "A kereső szolgáltatás jelenleg nincs konfigurálva.",
  },
  "APP.UNEXPECTED": {
    status: 500,
    retryable: true,
    message: "Váratlan hiba történt. Próbáld újra egy kicsit később.",
  },
  // Csak naplókód (Workers-log keresés és riasztás): a Woo-webhook ilyenkor is 200-at ad, HTTP-válaszként nem megy ki.
  "JOBS.TRIGGER_FAILED": {
    status: 502,
    retryable: true,
    message: "A háttérfeladat indítása sikertelen.",
  },
} as const satisfies Record<string, { status: number; retryable: boolean; message: string }>;

export type ErrorCode = keyof typeof errorCatalog;
