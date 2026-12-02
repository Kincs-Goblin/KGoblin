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

## Rendelés-továbbítás (`forward-order`, KG-73)

- **Indító:** a Woo order-webhook (`apps/web`, `app/api/webhooks/woo/[brand]`) aláírt, `processing` állapotú
  `order.created`/`order.updated` eseményre `{ brandId, orderId }` payloaddal, `forward-order:<brand>:<orderId>`
  globális idempotencia-kulccsal és `<brand>:<orderId>` `concurrencyKey`-jel indítja (`TRIGGER_SECRET_KEY` a web
  szerveroldali env-jében). A task-indítás hibája után is 200 a webhook-válasz (a Woo nem küldi újra, és 5 hiba után
  letiltja a webhookot), a kimaradt indítás hibanaplóba kerül.
- **Logika:** `src/domain/orders/` (tiszta függvények, Woo- és beszállítói port), task: `src/trigger/forward-order.ts`
  (`concurrency: { perKey: 1, total: 1 }`, 6 kísérlet exponenciális backoff-fal). A Woo-rendelést REST v3-mal olvassa
  (`getFulfillmentOrder`: szállítási cím és tételek); a tétel SKU-ja a beszállítói SKU.
- **Állapottár a Woo-rendelés metája:** `kg_forward_status`, `kg_supplier_order_id`, `kg_supplier_forwarded_at`; minden
  lépésről belső rendelési megjegyzés. Ha az azonosító már rögzítve van, nincs beszállítói hívás.
- **Nincs vak újrapróba:** a `placeOrder` előtt kötelező `forward_pending` jelölés. Küldés előtti hiba
  (`SUPPLIER.UNAVAILABLE`) → `forward_not_sent` és Trigger.dev-újrapróba; minden más nem egyértelmű kimenet
  (időtúllépés küldés után, váratlan hiba, egy korábbi futásból ottmaradt `forward_pending`) → `forward_uncertain`,
  riasztás (`onFailure` → `reportTaskFailure`), és csak kézi újraküldés.
- **Kézi újraküldés:** `docs/runbooks/forward-order.md` (Trigger.dev dashboard, `manualRetry: true`; bizonytalan
  állapotból előbb hivatkozás szerinti keresés a beszállítónál).
- **Teszt:** `src/domain/orders/forward-order.test.ts` (fake Woo + fake beszállító), `src/trigger/forward-order.test.ts`.
