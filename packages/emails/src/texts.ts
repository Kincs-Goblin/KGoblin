/** A közös layout szövegei; a brandfüggő szöveg (név, `footerNote`) a brand-configból jön. */
export const layoutTexts = {
  taxNumber: "Adószám",
  registrationNumber: "Cégjegyzékszám",
  contactEmail: "Email",
  contactPhone: "Telefon",
  website: "Webshop",
  automatedNotice: "Ezt a levelet automatikusan küldtük.",
} as const;

const greeting = (firstName?: string) => (firstName ? `Szia, ${firstName}!` : "Szia!");

/** A tranzakciós sablonok (KG-86) szövegei; a változó adat (rendelésszám, név, összeg) a props-ból jön. */
export const transactionalTexts = {
  greeting,
  orderConfirmation: {
    subject: (orderNumber: string) => `Megkaptuk a rendelésed (#${orderNumber})`,
    preview: (orderNumber: string) => `A(z) #${orderNumber} rendelésed fizetése sikeres volt.`,
    heading: "Köszönjük a rendelésed!",
    intro: (orderNumber: string) =>
      `A(z) #${orderNumber} rendelésed fizetése sikeres volt, hamarosan összekészítjük és feladjuk.`,
    itemsTitle: "Tételek",
    quantity: (quantity: number) => `${quantity} db`,
    subtotal: "Részösszeg",
    discount: "Kedvezmény",
    shipping: "Szállítás",
    total: "Végösszeg",
    paymentMethod: "Fizetési mód",
    deliveryEstimate: "Várható szállítási idő",
    shippingAddress: "Szállítási cím",
    billingAddress: "Számlázási cím",
    withdrawal: "Az elállási jogodról és a menetéről az elállási tájékoztatóban olvashatsz:",
    withdrawalLink: "Elállási tájékoztató",
  },
  paymentFailed: {
    subject: (orderNumber: string) => `Sikertelen fizetés (#${orderNumber})`,
    preview: (orderNumber: string) => `A(z) #${orderNumber} rendelésed fizetése nem sikerült.`,
    heading: "A fizetés nem sikerült",
    intro: (orderNumber: string, total: string) =>
      `A(z) #${orderNumber} rendelésed (${total}) fizetése nem sikerült, ezért a rendelést még nem tudjuk teljesíteni.`,
    retry: "Az alábbi gombbal újra megpróbálhatod a fizetést:",
    action: "Fizetés újra",
  },
  orderShipped: {
    subject: (orderNumber: string) => `Úton a csomagod (#${orderNumber})`,
    preview: (orderNumber: string) => `A(z) #${orderNumber} rendelésed csomagját feladtuk.`,
    heading: "Feladtuk a csomagod!",
    intro: (orderNumber: string) => `A(z) #${orderNumber} rendelésed csomagját átadtuk a futárnak.`,
    carrier: "Szállító",
    trackingNumber: "Csomagszám",
    action: "Csomagkövetés",
  },
  invoiceIssued: {
    subject: (orderNumber: string) => `Elkészült a számlád (#${orderNumber})`,
    preview: (orderNumber: string) => `A(z) #${orderNumber} rendelésed számlája letölthető.`,
    heading: "Elkészült a számlád",
    intro: (orderNumber: string, invoiceNumber: string) =>
      `A(z) #${orderNumber} rendelésedről kiállítottuk a(z) ${invoiceNumber} számú számlát. Az alábbi linken letöltheted.`,
    action: "Számla letöltése",
  },
  accountWelcome: {
    subject: (brandName: string) => `Sikeres regisztráció - ${brandName}`,
    preview: (brandName: string) => `Elkészült a fiókod a(z) ${brandName} webshopban.`,
    heading: "Elkészült a fiókod",
    intro: (brandName: string) =>
      `Köszönjük, hogy regisztráltál a(z) ${brandName} webshopban. Belépés után gyorsabban rendelhetsz, és a rendeléseidet is követheted.`,
    notYou: "Ha nem te regisztráltál, írj nekünk, és töröljük a fiókot.",
    action: "Irány a webshop",
  },
  passwordReset: {
    subject: (brandName: string) => `Jelszó-visszaállítás - ${brandName}`,
    preview: "Új jelszót kértél a fiókodhoz.",
    heading: "Új jelszó beállítása",
    intro: "Új jelszót kértél a fiókodhoz. Az alábbi gombbal állíthatod be:",
    expiry: (minutes: number) => `A link ${minutes} percig érvényes, és csak egyszer használható.`,
    notYou: "Ha nem te kérted, hagyd figyelmen kívül ezt a levelet: a jelszavad nem változik.",
    action: "Új jelszó beállítása",
  },
} as const;
