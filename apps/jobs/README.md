# apps/jobs - Trigger.dev háttérjobok

Trigger.dev v4 (`@trigger.dev/sdk`) háttérjobok lapos szerkezetben (nincs UI, FSD nem kell):

| Mappa / Fájl | Tartalom |
|---|---|
| `trigger.config.ts` | Trigger.dev projektkonfiguráció és retry-szabályok |
| `src/trigger/` | task-definíciók (`brand-heartbeat.ts`) és központi életciklus-hookok (`init.ts`); vékonyak, a domaint és az adaptereket rakják össze |
| `src/domain/` | tiszta függvények és portok: env-séma (`env.ts`), idempotencia és heartbeat (`heartbeat.ts`), hibakód-katalógus (`errors/`), árazás (`pricing/`: árrés, ÁFA, kerekítés minor unitban) |
| `src/adapters/` | külső rendszerek a portok mögött: telemetria/Sentry (`telemetry.ts`), `suppliers/<név>`, `woo`, `billingo`, `meilisearch`, `resend`, `meta` |

Tervezett taskok, idempotencia, újrapróba és beszállítói szabályok:
`.agents/skills/kg-architecture/references/jobs-and-suppliers.md`.

## Futtatás és deploy

1. Az első `trigger dev` vagy `trigger deploy` előtt cseréld ki a `trigger.config.ts` fájlban a `project: "proj_kgoblin"` placeholder értéket a Trigger.dev Cloud projekt valódi `proj_...` azonosítójára (ez nem titok, a repóba commitolható), majd másold le az `.env.example` fájlt `.env.local` néven, és állítsd be a `TRIGGER_SECRET_KEY` értéket.
2. Lokális fejlesztés (Trigger.dev dev CLI):
   ```bash
   pnpm --filter @kg/jobs dev
   ```
3. Tesztek és típusellenőrzés:
   ```bash
   pnpm --filter @kg/jobs test
   pnpm --filter @kg/jobs typecheck
   ```
4. Éles deploy (a `main` ágról vagy kézi lépésként):
   ```bash
   pnpm --filter @kg/jobs run deploy
   ```

## Beszállítói adapter

A beszállító-független szerződés a `src/domain/suppliers/` alatt van (`SupplierPort`: `fetchCatalog`, `placeOrder`,
`getOrderStatus`; műveletenként engedett `SUPPLIER.*` hibakódok). A `placeOrder` küldés utáni hibája
`SUPPLIER.ORDER_FORWARD_UNCERTAIN`: ilyenkor nincs vak újrapróba. Az adaptert a `SUPPLIER_ADAPTER` változó
választja ki: üresen csak `NODE_ENV=development` vagy `test` mellett fut a determinisztikus fake
(`src/adapters/suppliers/fake/`, konfigurálható hibákkal), minden más környezetben (deployolt Trigger.dev worker, demo,
éles) a változó kötelező, a demóban `SUPPLIER_ADAPTER=fake`. A fake állapota példányonként él: a
`createSupplierAdapterFromEnv` minden híváskor új példányt ad, ezért a taskok közti lokális E2E-hez (KG-73, KG-74)
közös példány kell. Valódi beszállító csak kifejezett beállításra.

## Beszállítói feed-szinkron (`supplier-feed-sync`, KG-70)

A `src/trigger/supplier-feed-sync.ts` óránként (`15 * * * *`) brandenként és beszállítónként indít egy
`supplier-feed-sync` futást a brand-config `supplierSync` blokkja szerint, futásonkénti idempotencia-kulccsal
(`supplier-feed-sync:<brand>:<supplier>:<runKey>`, ütemezett futásnál a `runKey` a tervezett időpont). Kézzel a
`triggerSupplierFeedSync` indítja.

- **Menet** (`src/domain/catalog-sync/`): feed (`SupplierPort.fetchCatalog`) → Zod (hibás, eltérő pénznemű és duplikált
  SKU-jú sor a riport `rejected` listájába) → leképezés (`categoryMap`, `attributeMap`, eladási ár a `domain/pricing`
  szerint) → diff a Woo meta mezői (`_kg_supplier`, `_kg_supplier_sku`, `_kg_ean`) alapján → `products/batch` REST
  v3-mal, 100-as csomagokban (`src/adapters/woo/catalog.ts`).
- **Biztonságos alapállapot:** `supplierSync` blokk nélkül nincs szinkron; `pricing` blokk nélkül a futás megáll
  (`PRICING.CONFIG_MISSING`); a beszállító csak akkor fut, ha a `SUPPLIER_ADAPTER` is őt választja. Új termék alapból
  piszkozat, leképezett kategória nélkül mindig az.
- **Nincs törlés:** 0 készlet vagy eltűnt termék „nincs készleten” vagy piszkozat (`onZeroStock`, `onMissing`). Üres
  feed meglévő termékek mellett `SUPPLIER.FEED_INVALID`, Woo-írás nélkül.
- **Utána:** minden sikeres batch módosult termékeire `reindex-search` indul (hibája nem állítja meg a szinkront, az
  éjszakai teljes reindex pótolja); a storefront-cache-t a REST-írás által kiváltott Woo `product.*` webhook
  revalidálja.
- **Újrafuttatható:** a diff minden futáskor a Woo aktuális állapotából készül, így a megszakadt futás retryja nem
  hoz létre duplikált terméket.
- A Woo REST v3 kliens (`@kg/woo-client/rest`) `server-only` importját a tesztben a `vitest.config.ts`, a Trigger.dev
  buildben a `bundler/server-only-stub.ts` plugin cseréli üres modulra.
