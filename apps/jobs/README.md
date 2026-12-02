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

## Tranzakciós email (Resend)

A `send-email` task (`src/trigger/send-email.ts`, KG-85) az `@kg/emails` típus-regiszteréből (`emailTemplates`:
email-típus → props-séma, tárgy, sablon) renderel, és a `src/adapters/resend/` fetch-alapú kliensével küld
(`POST /emails`). Bemenet: `{ brandId, type, referenceId, to, props }`; a `props`-ot a típus sémája validálja.

- **Feladó brandenként:** a brand-config `email.sender` blokkja (`name`, `address`, `replyTo`, `apiKeyEnv`). Ha
  hiányzik, vagy az `apiKeyEnv` nevű változó üres, nincs küldés (`JOB.CONFIG_MISSING`, fail-closed). A kulcs
  brandenként külön env-változó (pl. `RESEND_GAMER_API_KEY`), így a domainre korlátozott Resend-kulccsal az egyik
  brand kulcsa nem küldhet a másik nevében.
- **Idempotencia:** `send-email:<brand>:<típus>:<referenceId>` (rendelés-emailnél a `referenceId` a Woo
  rendelés-azonosító). Ezzel indul a Trigger.dev futás (`triggerSendEmail`, globális kulcs), és ez megy a Resend
  `Idempotency-Key` fejlécében is: a Resend 24 órán belül ugyanarra a kulcsra és tartalomra nem küld újra.
- **Újrapróba csak biztos hibánál:** kapcsolódási hiba, 429 (`rate_limit_exceeded`) és 409
  `concurrent_idempotent_requests` után a Trigger.dev újrapróbál. Időtúllépés vagy kapcsolatbontás küldés után,
  5xx, illetve azonosító nélküli 2xx: `EMAIL.SEND_UNCERTAIN`, nincs automatikus újrapróba, az `onFailure` hook
  jelez. Kézi újraküldés: `triggerSendEmailManualRetry` (saját Trigger-kulcs, ugyanaz a Resend-kulcs, így 24 órán
  belül a már kiment levél nem megy ki kétszer).
- **Log:** csak brand, típus, `referenceId`, Resend-azonosító, hibakód és PII-mentes ok. Címzett, tárgy, tartalom
  és API-kulcs nem kerül logba és hibaüzenetbe (teszt: `src/trigger/send-email.test.ts`). A task payloadja (benne
  a címzett) a Trigger.dev futásadataiban tárolódik.
- **Domain és DNS (SPF, DKIM, DMARC):** `docs/process/email-dns.md`; a beállítás külső művelet, jóváhagyással.
- **Teszt:** élő Resend nélkül, a `src/adapters/resend/fake-resend.ts` memóriabeli szerverével.
