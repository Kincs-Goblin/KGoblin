# Hova kerüljön a kód

## Next.js + FSD összekötése (`apps/web`)

Mai és tervezett szerkezet (a ténylegeset az `apps/web/app/README.md` mutatja):

```
apps/web/
  app/                    Next App Router - CSAK routing
    [brand]/              a proxy a domainből ide írja át a kérést
      page.tsx            export { HomePage as default } from "@/pages/home"
      termekek/  termek/[slug]/  kategoria/[slug]/  kosar/  kereses/
      penztar/  fiok/  rendeles/[id]/                       (tervezett)
    api/
      cart/**/route.ts                vékony BFF kosár → `entities/cart/index.server`
      search/route.ts                 vékony BFF keresés → `shared/api/index.server`
      webhooks/woo/[brand]/route.ts   vékony: aláírás, Zod, revalidateTag, task indítása
                                      (kézi revalidáló végpont nincs, ADR-0014)
  pages/README.md         üres mappa: megakadályozza, hogy a Next a src/pages-t Pages Routernek vegye
  proxy.ts                domain → brand rewrite (Next 16 előtt: middleware.ts)
  src/                    FSD-rétegek
```

- A `page.tsx`, `layout.tsx` és `generateMetadata` csak re-export vagy vékony kompozíció a `src/pages`-ből.
- Magyar, SEO-barát URL-ek (`/termek/<slug>`, `/kategoria/<slug>`); URL-szerkezet változtatása major
  változás (301-es átirányítással), csak kérésre.
- `generateStaticParams` brandenként a legnépszerűbb termékekre és minden kategóriára; a többi ISR.

## Rétegek és tervezett szeletek

| Réteg | Mire | Tervezett szeletek (kiindulás, nem kötelező lista) |
|---|---|---|
| `app` | providerek, globális stílus, brand-téma injektálása, Sentry/PostHog init | - (nem szeletelt) |
| `pages` | egy útvonal kompozíciója, logika nélkül | `home`, `catalog`, `product`, `search`, `cart`, `checkout`, `order-confirmation`, `account`, `auth`, `legal`, `not-found` |
| `widgets` | több oldalon visszatérő nagy blokk | `header`, `footer`, `mega-menu`, `product-grid`, `product-gallery`, `cart-drawer`, `checkout-summary`, `filter-panel` |
| `features` | felhasználói művelet (űrlap, gomb + mutáció) | `add-to-cart`, `update-cart-item`, `apply-coupon`, `filter-products`, `search-products`, `select-shipping`, `select-payment`, `submit-checkout`, `auth-login`, `auth-register`, `auth-logout` |
| `entities` | üzleti entitás: típus, lekérés, megjelenítés | `product`, `category`, `cart`, `order`, `customer`, `brand` |
| `shared` | brand- és üzletfüggetlen alap | `ui` (shadcn), `lib` (pénzformázás, hibakódok, analytics-segéd), `api` (Woo-kontextus, cache-tagek, közös BFF-őrök: Origin, IP, Workers rate limit binding, méretkorlátos JSON), `config` (env-séma, útvonalak, host → brand feloldás) |

Szeletet akkor hozz létre, amikor az első valódi kód megjelenik; üres szeletet ne commitolj.

## Melyik kód hová

| Mit írsz | Hely |
|---|---|
| Útvonal / oldal | `app/[brand]/…/page.tsx` → re-export a `src/pages/<oldal>/ui/<Oldal>Page.tsx`-ből |
| Termék lekérése (RSC) | `entities/product/api/get-product.ts` (`server-only`), export az `index.server.ts`-ből |
| Termékkártya | `entities/product/ui/ProductCard.tsx` |
| Kosár BFF és állapot | `app/api/cart/**/route.ts` (vékony) → `entities/cart/index.server` + kliens FIFO `CartProvider` (`entities/cart`) |
| Kosárba tétel | `features/add-to-cart/ui/add-to-cart-button.tsx` (`useCart().addItem` a kosár BFF felé) |
| Checkout beküldése | `app/api/checkout/**/route.ts` (vékony BFF, a `shared/api` közös BFF-őreivel) + `features/submit-checkout/` (Zod-űrlapséma a `model/`-ben, UI a `ui/`-ban) |
| Kosár-drawer | `widgets/cart-drawer/` (összerakja a `cart` entitást és a cart-featureöket) |
| Webhook | `app/api/webhooks/woo/[brand]/route.ts` (vékony) → `packages/woo-client` aláírás + séma |
| Woo HTTP-kliens, Zod-sémák | `packages/woo-client` (nem az appban) |
| Brand-config, tokenek | `packages/brand-config`; az appban csak a `shared/config` olvassa |
| shadcn komponens | `shared/ui/` (`pnpm dlx shadcn add …` az `apps/web`-ben; Base UI alapú, utána tokenekre igazítva) |
| Animációs tokenek, közös Motion-elemek | `shared/ui/motion/` (időtartam, easing, rugó, `Reveal`, `MotionProvider`) |
| Egy entitáshoz vagy featureshöz kötött animáció | a szelet `ui/`-jában, kliens-levélkomponensként, a `shared/ui/motion` tokenjeivel |
| Pénzformázás, dátum | `shared/lib/format/` |
| Env-változók sémája | `shared/config/env.ts` (Zod, külön server és client séma) |
| Szövegek | a szelet `config/texts.ts`-e vagy a brand texts; JSX-be nem írunk szöveget |
| Típusok | a szelet `model/types.ts`-e; komponensfájlban nem definiálunk megosztott típust |
| Háttérmunka (email, beszállító, számla) | `apps/jobs` (lásd `jobs-and-suppliers.md`), a webből csak a task indítása |
| Email-sablon, közös email-layout, render (HTML + plain-text) | `packages/emails` (`@kg/emails`); a küldés (Resend) az `apps/jobs` `send-email` taskjában. Részletek lent |

### Email-sablonok: `packages/emails` (KG-84 döntés)

A React Email sablonok saját workspace-csomagban vannak, nem az `apps/jobs/src/emails` alatt:

- **Elkülönített JSX/React-függőség:** az `apps/jobs` lapos, UI nélküli Node-kód marad; a React, a
  `react-email` és a TSX-beállítás csak az `@kg/emails`-ben él.
- **Előnézet és teszt önállóan:** a `react-email dev` szerver (`pnpm --filter @kg/emails preview`, port 3010) és
  a snapshot-tesztek Trigger.dev nélkül futnak; a sablonnal dolgozónak nem kell a jobs környezete.
- **Tiszta határ:** a csomag csak renderel (`renderEmail` → `{ html, text }`; a típus-regiszter
  `renderEmailTemplate` → tárgy, HTML, plain-text), nem küld, nem ír logot és nem ismer titkot. A küldés, az
  idempotencia és a Resend-kulcs az `apps/jobs`-ban van (`adapters/resend` és `send-email` task, KG-85).
- **Brand a configból:** a layout a `packages/brand-config` téma-tokenjeiből és opcionális `email` blokkjából
  (logó, jogi adat, elérhetőség, színfelülírás, elállási tájékoztató, várható szállítási idő) dolgozik; a hiányzó
  mezőt alapérték pótolja, vagy a sor kimarad.

Új sablon: `packages/emails/src/templates/<nev>.tsx` (az `EmailLayout` és a `layout/elements.tsx` elemeiből, saját
szín nélkül), szövegek a `src/texts.ts`-ben, regiszterbejegyzés Zod-sémával (`serverOnly: true`, ha a props
rendelésadatot vagy titkos linket hordoz), mintaadat a `src/preview/`-ben, előnézeti fájl brandenként az
`emails/<brand>/<nev>.tsx` alatt, snapshot-teszt a sablon mellett.

## Tesztek helye

A tesztfájl a forrás mellé kerül (`*.test.ts`), a Steiger ignorálja. E2e: `apps/web/e2e/`. Woo-mockok:
`packages/woo-client/test/fixtures/` (valódi, anonimizált Store API-válaszokból).
