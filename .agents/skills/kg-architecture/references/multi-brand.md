# Multi-brand

Egy Next app, több brand. Minden brandnek saját domainje, arculata, szövegei és saját WooCommerce-példánya
van. Az első brand a gamer shop; egy új brand bevezetése **config + téma + Woo-példány**, kódmásolás nélkül.

## Brand feloldása

1. `proxy.ts`: a `Host` headerből a `packages/brand-config` domainlistája alapján megkeresi a brandet, és a
   kérést átírja (rewrite) `/<brand>/<eredeti útvonal>`-ra. Ismeretlen host: 404 (`BRAND.UNKNOWN_HOST`),
   nem egy „alapértelmezett” brand (fail-closed).
2. Az `app/[brand]/layout.tsx` a `brand` paraméterből tölti a configot, és a `src/app` providerein át adja
   tovább (téma, szövegek, analytics ID-k).
3. Szerveroldali kód a brandet paraméterként kapja (`getProduct(brand, slug)`), nem globális állapotból.
4. Lokálisan: `<brand>.localhost:3000` aldomainek (a brand `domains` listájában szerepelnek). A `?brand=`
   query paraméter kizárólag `NODE_ENV === "development"` módban él (ismeretlen `?brand=` → 404); éles és
   előnézeti környezetben figyelmen kívül marad, és csak a `Host` fejléc dönt (KG-8 / KG-37 döntés).

## Brand-config (`packages/brand-config`)

Brandenként egy típusos objektum (Zod-dal validálva build időben):

| Mező | Példa | Megjegyzés |
|---|---|---|
| `id` | `gamer` | stabil, kisbetűs, URL-ben és cache-tagben is szerepel |
| `domains` | `["<gamer-domain>.hu", "www.<gamer-domain>.hu"]` | production és demo domainek |
| `woo.baseUrlEnv` | `WOO_GAMER_URL` (az env-változó neve, nem az értéke) | a titkok (`WOO_GAMER_CONSUMER_KEY/SECRET`, `WOO_GAMER_WEBHOOK_SECRET`) csak env-ben |
| `locale`, `currency` | `hu-HU`, `HUF` | |
| `theme` | tokenek: szín, tipográfia, radius, árnyék | CSS-változókká alakul, a Tailwind ezekre hivatkozik (a ritkaság/felület kiegészítő tokenek a 2. brandnél, az M6-ban általánosulnak) |
| `texts` | brandhang, SEO-alapszövegek | a slice `config/texts.ts` szövegeinek brandenkénti felülírása a 2. brand bevezetésekor (M6) épül ki |
| `merchandising` | `rarityThresholds`, opcionális `freeShippingThresholdMinor` | megjelenítési szabályok és belföldi ingyenes szállítási sáv küszöbe minor unitban |
| `email` (opcionális) | `{ logo, colors, legal, contact, sender }` | tranzakciós emailek (`@kg/emails`, KG-84): logó (`https://` vagy `/útvonal`), hex színfelülírás világos/sötét sémára, jogi adat és elérhetőség a láblécben. Hiányzó mezőnél: paletta a témából, logó helyett a brand neve, jogi sor nélkül. `sender` (KG-85): `name`, `address`, `replyTo`, `apiKeyEnv` (a Resend-kulcs env-neve); nélküle a brand nem küld emailt (fail-closed), domain és DNS: `docs/process/email-dns.md` |
| `payments` | `["stripe", "barion", "simplepay"]` | csak megjelenítési sorrend és engedélyezés; a forrás a Woo |
| `stripePublishableKeyEnv` | `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_GAMER` | opcionális; a publikus Stripe kulcs env-neve (egyedi brandenként, `shared/config/env.ts` oldja fel) |
| `paymentRedirectHosts` | `["custom.gateway.hu"]` | opcionális extra engedélyezett külső fizetési redirect hostok (a brand domainjein és gateway alaplistáján felül, `getAllowedPaymentRedirectHosts`) |
| `analytics` | Meta pixel ID, PostHog projekt, GA/Merchant ID | publikus ID-k; a CAPI-token env-ben. Még nincs a sémában: a mérés bekötésekor kerül be |
| `search` | Meilisearch index neve | `products_<brand>` |
| `pricing` | `{ defaultRule: { percentBasisPoints: 3000, minMarginMinor: 1000 }, categoryRules, rounding }` | opcionális; árrés bázispontban és minor unitban, ÁFA-kulcs, nettó/bruttó, kerekítési sávok (alapértékek: `pricingDefaults`: 27%, nettó beszerzés, bruttó Woo-ár, 990-re végződés). Az árrés felár a nettó beszerzési árra (markup), nem a végárból számolt árrés. A kategória-szabály csak a termékhez közvetlenül rendelt slugra illeszkedik, a szülőkategóriára nem. A séma tiltja a sávhatáron visszaugró kerekítést. Hiányában a jobok nem számolnak árat (fail-closed). Csak az `apps/jobs` `domain/pricing` használja (`KG-69`), kliens-komponens soha nem kaphatja meg (üzleti adat) |
| `supplierSync` | `{ suppliers: [{ id: "fake", categoryMap, attributeMap, newProductStatus, onZeroStock, onMissing }], wooPriceDecimals }` | opcionális; az `apps/jobs` `supplier-feed-sync` beszállítónkénti beállítása (`KG-70`). Hiányában a brandre nem fut szinkron (kikapcsolt állapot); a szinkronhoz `pricing` is kell. A beszállító csak akkor fut, ha a környezet `SUPPLIER_ADAPTER` értéke is őt választja (a brand-config minden környezetben ugyanaz, így a demo fake nem írhat az éles Woo-ba). Alapértékek: új termék piszkozat, 0 készlet és eltűnt termék „nincs készleten”; a `wooPriceDecimals` HUF-nál 0, más pénznemnél kötelező (fail-closed) |
| `billingo` | `{ apiKeyEnv: "BILLINGO_GAMER_API_KEY", blockId }` | a kulcs értéke csak Trigger.dev env-ben; a sémában opcionális (`KG-80`), nélküle a brand nem számláz (fail-closed); a gamer `blockId` a `KG-83` sandbox-beüzemeléskor kerül be (ADR-0015) |

## Elkülönítés (kockázatos terület)

- Cache-tag, Meilisearch-index, cookie, Trigger.dev idempotencia-kulcs: **mindig brand-előtaggal**.
- Egyik brand Woo-tokenje vagy kosártokenje soha nem mehet másik brand Woo-jához. A `createWooClient(brand)`
  az egyetlen belépési pont, és a brandből veszi a végpontot és a titkot.
- Analytics és CAPI-esemény a saját brand pixeléhez megy.
- E2e és vizuális ellenőrzés minden érintett brandre lefut.

## Téma

- Design tokenek az első naptól: `--color-primary`, `--radius`, `--font-heading` stb. A komponensben hex
  szín vagy brandre utaló osztálynév nem lehet.
- A shadcn komponensek a tokenekre hivatkoznak; brandenkénti eltérés variánsként vagy tokenként, nem
  elágazó kódként.
- Az arculati színek forrása a brand arculati kézikönyve vagy Figma-változói, nem képernyőkép.
- A brand saját díszítő grafikái (pl. pergamen, oszlop, hero, lebegő tárgyak) a `theme.assets` mezőben, a fájlok
  az `apps/web/public/brands/<brand>/` alatt (ADR-0020). Grafika nélkül a felület tisztán tokenekből épül. A
  grafikák készítése: `kg-brand-design` skill.

## Új brand bevezetése (checklist)

1. ADR, ha a brand eltér a mintától (pl. más pénznem vagy nyelv) - különben elég a ticket.
2. Woo-példány (ADR-0008: a VPS-en, Docker Compose-zal, Cloudflare mögött), HPOS, `kg-headless` plugin, gateway pluginek.
3. `packages/brand-config`: új bejegyzés; env-változók a Workers Buildsben, a `wrangler.jsonc`-ben (nem titok) vagy Worker-secretként, és a Trigger.dev-ben (beleértve a brand `billingo.blockId` és `billingo.apiKeyEnv` bejegyzését a configban és a Billingo V3 API kulcs értékét a Trigger.dev env-ben, ADR-0015, `KG-16`-tól).
4. Domain a Cloudflare Workerhez (custom domain) és a brand-config `domains` listájába; demo-domain.
5. Meilisearch-index, Merchant feed, Meta pixel és CAPI, PostHog projekt.
6. Beszállítói adapterek hozzárendelése a brandhez (`apps/jobs`).
7. E2e a brandre, aztán a release folyamat szerint ki.
