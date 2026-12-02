# apps/jobs - Trigger.dev háttérjobok

Trigger.dev v4 (`@trigger.dev/sdk`) háttérjobok lapos szerkezetben (nincs UI, FSD nem kell):

| Mappa / Fájl | Tartalom |
|---|---|
| `trigger.config.ts` | Trigger.dev projektkonfiguráció és retry-szabályok |
| `src/trigger/` | task-definíciók (`brand-heartbeat.ts`, `reindex-search.ts`, `issue-invoice.ts`, `send-email.ts`, `send-order-confirmation.ts`) és központi életciklus-hookok (`init.ts`); vékonyak, a domaint és az adaptereket rakják össze |
| `src/domain/` | tiszta függvények és portok: env-séma (`env.ts`), idempotencia és heartbeat (`heartbeat.ts`), hibakód-katalógus (`errors/`), árazás (`pricing/`: árrés, ÁFA, kerekítés minor unitban), számlázás (`invoice/`: Billingo-port, Woo → számla leképezés, kiállítás) |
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
  hiányzik, vagy az `apiKeyEnv` nevű változó üres vagy fejlécbe nem illő, nincs küldés (`JOB.CONFIG_MISSING`,
  fail-closed). Ezt a `triggerSendEmail` már az indítás előtt ellenőrzi (nincs futás és riasztás), a futás pedig
  újra; a kulcs env-változójának ezért a hívó jobs worker környezetében is meg kell lennie. A feladó címe és a
  kulcs env-neve brandenként egyedi (`validateBrands`), így a domainre korlátozott Resend-kulccsal az egyik brand
  nem küldhet a másik nevében.
- **Idempotencia:** `send-email:<brand>:<típus>:<referenceId>` (rendelés-emailnél a `referenceId` a Woo
  rendelés-azonosító). Ezzel indul a Trigger.dev futás (`triggerSendEmail`, globális kulcs), és ez megy a Resend
  `Idempotency-Key` fejlécében is: a Resend 24 órán belül ugyanarra a kulcsra és tartalomra nem küld újra. A típus
  az eseményt jelöli (`order-shipped`), és típus + `referenceId` egyszer megy ki: ha ugyanaz az esemény többször
  jöhet ugyanarra a rendelésre, a `referenceId` hordozza az egyediséget (pl. `1001-2`). A `notice` minta típusnak
  nincs éles hívója.
- **Újrapróba csak biztos hibánál:** kapcsolódás előtti hiba (DNS, elérhetetlen hálózat, elutasított kapcsolat,
  TLS-tanúsítvány), 429 (`rate_limit_exceeded`) és 409 `concurrent_idempotent_requests` után a Trigger.dev
  újrapróbál. Időtúllépés vagy kapcsolatbontás küldés után, 5xx, illetve azonosító nélküli 2xx:
  `EMAIL.SEND_UNCERTAIN`, nincs automatikus újrapróba, az `onFailure` hook jelez. Váratlan (nem `AppError`) hiba
  a küldés előtt keletkezik, ezért `APP.UNEXPECTED`-del áll meg, újrapróba nélkül.
- **Kézi újraküldés:** `triggerSendEmailManualRetry({ ...payload, retryId, confirmedNotDeliveredInResend: true })`.
  Megerősítés nélkül nem indul (`EMAIL.MANUAL_RETRY_UNCONFIRMED`): a Resend csak 24 óráig őrzi a kulcsot, utána
  ugyanazzal a kulccsal is duplán küldene. Teendő: a Resend felületén (Emails, a címzettre és az időpontra szűrve)
  ellenőrizd, hogy a levél nem ment ki, és csak utána indítsd. Alapból az eredeti Resend-kulcs marad (24 órán belül
  így a Resend is véd); `freshResendKey: true` friss kulcsot ad (`...:confirmed:<retryId>`), ha a Resend az eredeti
  kulcsra hibás választ tárolt (pl. 403 a domain hitelesítése előtt) vagy a tartalom változott (409
  `invalid_idempotent_request`). Az eredeti futás kora a Trigger.dev-ből nem bizonyítható megbízhatóan, ezért nincs
  automatikus 24 órás határ, a megerősítés kötelező.
- **Replay és ismételt esemény (kockázat):** a Trigger.dev dashboard „Replay” gombja (és a `runs.replay`) új futást
  indít ugyanazzal a payloaddal; 24 óra után ez duplán küldene, ezért a task Replay-futásban nem küld
  (`EMAIL.REPLAY_BLOCKED`), a kézi újraküldést kell használni. A Trigger.dev a **bukott** futás idempotencia-kulcsát
  törli (trigger.dev/docs/idempotency), így egy bizonytalan kimenetű futás után ugyanaz az esemény (pl. a Woo
  webhook újraküldése) új futást indít ugyanazzal a Resend-kulccsal: 24 órán belül a Resend dedupál, utána duplán
  menne ki. Az eseményforrást ezért úgy kell bekötni, hogy ugyanazt az eseményt 24 órán túl se küldje újra: a
  rendelés-visszaigazolás (KG-86) ezt a Woo-rendelés metájával oldja meg (lent).
- **Payload és titok:** a payload (benne a címzett és a props) a Trigger.dev futásadataiban tárolódik és a
  dashboardon látszik (külső adatfeldolgozó). Titok (pl. jelszó-visszaállító nyers token, ADR-0016) **soha** nem
  kerülhet bele; rendelés-emailnél csak hivatkozás (`orderId`) megy, a címzettet és a tartalmat a task a Woo REST
  v3-ból olvassa. A regiszter `serverOnly` típusait (`order-confirmation`, `payment-failed`, `order-shipped`,
  `invoice-issued`, `password-reset`) a `send-email` payloadból nem fogadja el (`JOB.INVALID_PAYLOAD`); payloadból
  csak a `notice` és az `account-welcome` küldhető.
- **Log:** csak brand, típus, `referenceId`, Resend-azonosító, hibakód és PII-mentes ok. Címzett, tárgy, tartalom
  és API-kulcs nem kerül logba és hibaüzenetbe (teszt: `src/trigger/send-email.test.ts`).
- **Domain és DNS (SPF, DKIM, DMARC):** `docs/process/email-dns.md`; a beállítás külső művelet, jóváhagyással.
- **Teszt:** élő Resend nélkül, a `src/adapters/resend/fake-resend.ts` memóriabeli szerverével; a kapcsolódási
  hiba felismerését egy valós Node `fetch` is ellenőrzi zárt helyi portra.

## Rendelés-visszaigazolás (`send-order-confirmation`, KG-86)

- **Indító:** az `apps/web` order-paid jobjai (`order-paid-jobs.ts`) a `forward-order` mellett `{ brandId, orderId }`
  payloaddal, `send-order-confirmation:<brand>:<orderId>` globális idempotencia-kulccsal és `<brand>:<orderId>`
  `concurrencyKey`-jel. A task `concurrency: { perKey: 1, total: 1 }`.
- **Feladó nélküli brand** (`email.sender` hiányzik, ma minden brand): a task a Woo hívása és küldés nélkül, hiba és
  riasztás nélkül zár (`skipped_not_configured`). Feladóval, de hiányzó Resend-kulccsal `JOB.CONFIG_MISSING`.
- **Menet** (`src/domain/email/order-confirmation.ts`): rendelés REST v3-mal (`getOrder`) → nem `processing` vagy
  `completed` rendelésnél kihagyás → props a regiszter sémáján (`EMAIL.ORDER_INVALID`, ha nincs érvényes számlázási
  email-cím vagy számlázási cím, vagy a rendelésből nem állítható elő; a számlázási cím a magyar számlázás miatt
  kötelező) → render és küldő kliens (`prepareTransactionalEmail`) → `sending` jelölés → Resend-hívás
  (`send-email:<brand>:order-confirmation:<orderId>` kulccsal) → `sent` jelölés. Ami a `sending` jelölés előtt bukik el
  (konfiguráció, render, váratlan hiba), nem ír metát. Összegek: tételenként a kedvezmény előtti bruttó
  (`subtotal + subtotal_tax`), kedvezmény, szállítási sorok, díjak; a végösszeg a Woo `total`-ja.
- **Jogi tartalom:** az elállási tájékoztató linkje a brand-config `email.withdrawalInfoUrl` mezőjéből jön, és
  `email.sender` mellett a séma kötelezővé teszi (fail-closed: feladóval rendelkező brand nem küldhet visszaigazolást
  nélküle). A várható szállítási idő (`email.deliveryEstimate`) opcionális; hiányában a sor kimarad.
- **Állapottár:** a Woo-rendelés `kg_email_order_confirmation` metája (`sending` / `not_sent` / `sent`). `sent` után
  minden későbbi futás (Replay, kézi indítás) küldés nélkül zár, a Resend 24 órás kulcsa után is. Biztosan el nem ment
  levélnél (pozitív lista: `RESEND.CONNECT_FAILED`, `RATE_LIMITED`, `QUOTA_EXCEEDED`, `AUTH_FAILED`, `REJECTED`) a meta
  `not_sent`. Ezek közül csak a `CONNECT_FAILED` és a `RATE_LIMITED` újrapróbálható: azokat a Trigger.dev ugyanabban a
  futásban újrapróbálja (legfeljebb 5 kísérlet); a többi (`QUOTA_EXCEEDED`, `AUTH_FAILED`, `REJECTED`) azonnal megáll.
  Minden más kimenetnél (`EMAIL.SEND_UNCERTAIN`, köztük a 408/425/499 és az 5xx, `RESEND.IDEMPOTENCY_MISMATCH`,
  `RESEND.IDEMPOTENCY_IN_PROGRESS`, váratlan hiba) a `sending` marad: minden későbbi futás `EMAIL.SEND_UNCERTAIN`-nel áll
  meg, küldés nélkül.
- **Nincs automatikus újraindítás:** a task meta-írásai `order.updated` webhookot váltanak ki, és a Trigger.dev a bukott
  futás idempotencia-kulcsát törli. Ezért az `apps/web` `order-paid-jobs` nem indítja a taskot, ha a webhook rendelésén
  a `kg_email_order_confirmation` meta már megvan (bármilyen értékkel; `ORDER_PAID_TASK_STATE_META`). Így egy tartós hiba
  (pl. nem hitelesített domain) nem indít önmagát újra futásokat; az automatikus indítás csak az első, meta nélküli
  webhookra történik (és ugyanarra a kulccsal futó, még élő futásra dedupál).
- **Kézi újraküldés:**
  - `not_sent` után (az ok, pl. a domain hitelesítése vagy a keret, javítva): indítsd újra a futást (Replay); metát nem
    kell állítani.
  - `EMAIL.SEND_UNCERTAIN` után: a Resend felületén ellenőrizd, kiment-e a levél; ha nem, állítsd a metát `not_sent`-re
    (Woo admin), és indítsd a Replay-t. A `sending` nem mindig jelent elindult küldést: ha a `sending` írásának válasza
    elveszett (időtúllépés), de a Woo elfogadta, a levél el sem indult.
  - A Resend a hibás választ is eltárolhatja a kulcsra (24 óráig; nem ellenőrzött): ha a Replay ugyanazt a hibát adja,
    várd ki a 24 órát. Friss kulcsos kézi út ennél a tasknál nincs.
- **Riasztás:** a „riasztás” ma a `tasks.onFailure` hibalogja (`adapters/telemetry.ts`, `console.error`); a
  Sentry-riasztás a KG-88-cal jön. A visszaigazolás bekapcsolása előtt legyen figyelt hibalog vagy KG-88.
- **Bekapcsolás (feladó beállítása):** a feladó nélküli futások nem írnak metát. A feladó bekapcsolása után a már
  fizetett, `processing` állapotú régebbi rendelések a következő módosításukkor (megjegyzés, admin szerkesztés) késve
  visszaigazolást kaphatnak, ha az eredeti futás idempotencia-kulcsa már nem érvényes. Ha ez nem kívánt, a
  bekapcsolás előtt ezeknél a rendeléseknél állítsd a metát `sent`-re.
- **Log:** csak brand, rendelés-azonosító, kimenet, Resend-azonosító, hibakód és PII-mentes ok.
- **Teszt:** `src/trigger/send-order-confirmation.test.ts` (fake Woo + fake Resend).

## Beszállítói feed-szinkron (`supplier-feed-sync`, KG-70)

A `src/trigger/supplier-feed-sync.ts` óránként (`15 * * * *`) brandenként és beszállítónként indít egy
`supplier-feed-sync` futást a brand-config `supplierSync` blokkja szerint, futásonkénti idempotencia-kulccsal
(`supplier-feed-sync:<brand>:<supplier>:<runKey>`, ütemezett futásnál a `runKey` a tervezett időpont). Kézzel a
`triggerSupplierFeedSync` indítja.

- **Menet** (`src/domain/catalog-sync/`): feed (`SupplierPort.fetchCatalog`) → Zod (hibás, eltérő pénznemű és duplikált
  SKU-jú sor a riport `rejected` listájába) → leképezés (`categoryMap`, `attributeMap`, eladási ár a `domain/pricing`
  szerint) → diff a Woo meta mezői (`_kg_supplier`, `_kg_supplier_sku`, `_kg_ean`) alapján, azonosító szerint növekvő
  lapozással → `products/batch` REST v3-mal, 50-es csomagokban, 120 s írási időkorláttal (`src/adapters/woo/catalog.ts`).
- **Biztonságos alapállapot:** `supplierSync` blokk nélkül nincs szinkron; `pricing` blokk nélkül a futás megáll
  (`PRICING.CONFIG_MISSING`); a beszállító csak akkor fut, ha a `SUPPLIER_ADAPTER` is őt választja; nem HUF pénznemnél
  a `wooPriceDecimals` kötelező. Új termék alapból piszkozat, leképezett kategória nélkül mindig az.
- **Nincs törlés:** 0 készlet vagy eltűnt termék „nincs készleten” vagy piszkozat (`onZeroStock`, `onMissing`). Üres
  feed meglévő termékek mellett `SUPPLIER.FEED_INVALID`, Woo-írás nélkül. Arányküszöb nincs: egy csonka, de érvényes
  feed tömegesen jelöl „nem elérhetőnek” (küszöb és riasztás: KG-71). A visszaközzétett termék
  `_kg_supplier_unavailable` metáját a szinkron nem törli, csak üresre állítja.
- **Utána:** minden sikeres batch módosult termékeire `reindex-search` indul (hibája nem állítja meg a szinkront, az
  éjszakai teljes reindex pótolja); a storefront-cache-t a REST-írás által kiváltott Woo `product.*` webhook
  revalidálja (a webhook-route ma csak revalidál, reindexet nem indít).
- **Duplikáció elleni védelem:**
  - Sorosítás: `concurrency: { perKey: 1, total: 1 }`, `concurrencyKey` `<brand>:<supplier>`; a `total: 1` a kulcs
    nélküli (dashboard) futást is sorosítja.
  - A diff minden futáskor a Woo aktuális állapotából készül, így HTTP-hibával (5xx) elhasalt batch után a retry csak
    a hiányzót hozza létre.
  - Időtúllépés vagy elveszett válasz a batch-írásnál: `CATALOG_SYNC.WRITE_UNCERTAIN`, automatikus retry nélkül
    (a Woo ilyenkor még befejezheti az írást); a hiba a `tasks.onFailure` hibajelentőbe kerül (Sentry: KG-88), és a
    következő óránkénti futás friss diffel folytatja.
    Duplikáció csak akkor lehet, ha a Woo a következő futásig sem fejezi be a félbemaradt batchet.
  - Ha a Woo nem adja vissza az `_kg_*` metát (a listázás nem ismerné fel a terméket), a `products/batch`
    válaszának ellenőrzése `CATALOG_SYNC.META_MISSING`-gel megállítja a futást. Amíg a beszállítótól nincs
    termék a listában, az első létrehozás egyedül megy (próba), így ilyenkor futásonként legfeljebb egy duplikátum
    keletkezhet, és minden ilyen futás hibával zárul.
  - Más 4xx (érvénytelen kérés): `CATALOG_SYNC.WOO_REJECTED`, nem újrapróbálható; a 401/403/429 a woo-client szerint
    `WOO.UNAVAILABLE` marad.
- **Élesítési feltétel:** a lokális Docker-Woo-n végigpróbált első és második futás (`created: 0`, a meta és a
  piszkozatok látszanak `status=any` listázásban).

## Rendelés-továbbítás (`forward-order`, KG-73)

- **Indító:** a Woo order-webhook (`apps/web`, `app/api/webhooks/woo/[brand]`) aláírt, `processing` állapotú
  `order.created`/`order.updated` eseményre `{ brandId, orderId }` payloaddal, `forward-order:<brand>:<orderId>`
  globális idempotencia-kulccsal és `<brand>:<orderId>` `concurrencyKey`-jel indítja (`TRIGGER_SECRET_KEY` a web
  szerveroldali env-jében). A task-indítás hibája után is 200 a webhook-válasz (a Woo nem küldi újra, és 5 hiba után
  letiltja a webhookot), a kimaradt indítás hibanaplóba kerül.
- **Logika:** `src/domain/orders/` (tiszta függvények, Woo- és beszállítói port), task: `src/trigger/forward-order.ts`
  (`concurrency: { perKey: 1, total: 1 }`, 6 kísérlet exponenciális backoff-fal). A Woo-rendelést REST v3-mal olvassa
  (`getFulfillmentOrder`: szállítási cím és tételek). A beszállítói SKU a tétel termékének `_kg_supplier_sku`
  metájából jön (KG-70; a termékeket egy `products?include=` kéréssel kéri le), a Woo-SKU csak beszállítói meta nélküli terméknél tartalék; más
  beszállító terméke (`_kg_supplier`) vagy beszállítói termék variációja esetén `FORWARD.ORDER_INVALID`, hívás nélkül.
- **Állapottár a Woo-rendelés metája:** `kg_forward_status`, `kg_supplier_order_id`, `kg_supplier_forwarded_at`; minden
  lépésről belső rendelési megjegyzés. Ha az azonosító már rögzítve van, nincs beszállítói hívás.
- **Nincs vak újrapróba:** a `placeOrder` előtt kötelező `forward_pending` jelölés. Küldés előtti hiba
  (`SUPPLIER.UNAVAILABLE`) → `forward_not_sent` és Trigger.dev-újrapróba; minden más nem egyértelmű kimenet
  (időtúllépés küldés után, váratlan hiba, egy korábbi futásból ottmaradt `forward_pending`) → `forward_uncertain`,
  riasztás (`onFailure` → `reportTaskFailure`), és csak kézi újraküldés. A `manualRetry` csak a futás első kísérletében
  érvényes, a Trigger.dev-újrapróba az automatikus szabályt követi.
- **Kézi újraküldés:** `docs/runbooks/forward-order.md` (Trigger.dev dashboard, `manualRetry: true`): `forward_pending`
  jelölés, majd bármely állapotból hivatkozás szerinti keresés a beszállítónál; nem egyértelmű keresésnél
  `forward_uncertain`, küldés nélkül.
- **Teszt:** `src/domain/orders/forward-order.test.ts` (fake Woo + fake beszállító), `src/trigger/forward-order.test.ts`.

## Számlázás (`issue-invoice`, ADR-0015)

- Indítás: `triggerIssueInvoice({ brandId, orderId })`, idempotencia-kulcs `issue-invoice:<brand>:<orderId>`,
  `concurrencyKey` `<brand>:<orderId>`. A fizetett rendelés webhookjának bekötésére a taskra még nincs ticket.
- Konfiguráció: a brand-config `billingo: { apiKeyEnv, blockId }` blokkja; a kulcs értéke (pl.
  `BILLINGO_GAMER_API_KEY`) csak a Trigger.dev env-ben. Billingo-konfiguráció nélküli brandre a task
  `JOB.CONFIG_MISSING`-gel leáll (fail-closed).
- Sorosítás: a task `concurrency: { perKey: 1, total: 1 }`. A `perKey` rendelésenként sorosít; a `total: 1` azért
  kell, mert a `concurrencyKey` nélküli futások (pl. dashboard „Test”) közös poolban, a kulcsosokkal párhuzamosan
  futnának. A Billingo 3.0.14 séma a `vendor_id` egyediségét nem írja elő, így két párhuzamos futás két számlát
  hozhatna létre; ezt a sorosítás zárja ki.
- Idempotencia: a Trigger.dev kulcs mellett a Billingo `vendor_id` = `kg-<brand>-<orderId>`. Minden kiállítás
  előtt `GET /documents/vendor/{vendor_id}`, és a `POST /documents` előtt a rendelés-meta `kg_invoice_status`
  értéke `pending`.
- Bizonytalan eset (ADR-0015: újrapróba csak biztosan meg nem történt hívásnál):
  - kapcsolódás előtti hiba (`BILLINGO.CONNECT_FAILED`: DNS, elutasított kapcsolat), 401/402/403, 429: a kérés
    nem jutott el vagy nem dolgozták fel; `kg_invoice_status = not_created`, a Trigger.dev backoffal újrapróbál;
  - 400/422 elutasítás: `vendor_id` lekérdezés; ha nincs számla, `not_created` és `BILLINGO.REJECTED` (riasztás);
  - minden más (időtúllépés, küldés utáni hálózati hiba, 5xx, érvénytelen válasz): `vendor_id` lekérdezés; ha a
    számla nem található (a 404 csak pillanatfelvétel) vagy a lekérdezés is hibás, `invoice_uncertain` jelölés,
    belső rendelés-megjegyzés és nem újrapróbálható `INVOICE.UNCERTAIN` (riasztás az `onFailure` hookból);
  - `pending` meta számlaazonosító nélkül (a folyamat a POST közben leállt): automatikusan nem hoz létre számlát,
    `invoice_uncertain`.
- A talált vagy létrehozott számla ellenőrzése: sztornózott számla → `invoice_cancelled` és
  `INVOICE.DOCUMENT_CANCELLED`; a Billingo `gross_total` eltér a Woo `total`-tól → `invoice_total_mismatch` és
  `INVOICE.TOTAL_MISMATCH`. Mindkettő riaszt, sztornó nem történik.
- Kimenet a Woo rendelés-metában: `billingo_document_id`, `billingo_invoice_number`, `billingo_public_url`,
  `kg_invoice_status` (`pending` / `not_created` / `issued` / `invoice_uncertain` / `invoice_cancelled` /
  `invoice_total_mismatch`).
- PDF-link: a számla után a task 0, 15, 60 és 120 s várakozással (`wait.for`) kéri a nyilvános linket. Ha addig sem
  érhető el, a futás sikeres marad (figyelmeztető log), és bármelyik későbbi futás (pl. kézi újrapróba) pótolja.
- Kézi újrapróba (a Billingo felületének ellenőrzése után): `triggerIssueInvoiceManualRetry({ brandId, orderId,
  retryId })`; saját kulcs (`issue-invoice:<brand>:<orderId>:manual:<retryId>`, TTL 1 óra) és ugyanaz a
  `concurrencyKey`. **Ne a Trigger.dev dashboard „Test” futásával indítsd**: az `concurrencyKey` nélkül fut, és
  csak a task `total: 1` korlátja sorosítja; ha ezt valaki később emeli, a dashboard-futás párhuzamos lehet egy
  automatikus futással. Sztornó csak kézzel (runbook: KG-82).
- Leképezés: tételek kedvezmény előtti bruttó egységáron (ha a sorösszeg nem osztható a darabszámmal, a maradék
  darabok 1 Ft-tal drágábbak, pl. 1270 Ft / 7 db → 3 × 182 + 4 × 181), kuponok negatív tételként (egy ÁFA-kulcsnál
  kuponónként, vegyes kulcsnál kulcsonként), szállítás és díjak külön tételként; `settings.round: none`. HUF-ban
  minden összeg egész forint, és a tételek összege pontosan (tűrés nélkül) a Woo végösszege. A céges adatok a
  kg-headless `_billing_is_company` (`yes`/`no`), `_billing_company_name` és `_billing_tax_number` mezőiből
  jönnek (a 11 számjegyű adószám 8-1-2 alakra normalizálva). A teljesítés napja a `date_paid_gmt`-ből
  Europe/Budapest szerint számolt nap. Ha nem állítható elő pontos számla (nincs vagy 0%-os ÁFA-kulcs, tört forint,
  eltérő végösszeg, hiányzó vagy ellentmondó céges jelzés, nem HUF), `INVOICE.MAPPING_FAILED` és kézi ellenőrzés.
- Tesztek élő Billingo nélkül: `src/adapters/billingo/fake-server.ts` (memóriabeli API v3). A `vendor_id`
  egyediségét és a `GET /documents/vendor` 404-ét feltételezésként modellezi; élő ellenőrzés: KG-83.
- A Billingo-séma forrása: SwaggerHub `Billingo/Billingo` 3.0.14 (a SwaggerHub alapverziója, 2026-12-01).
- A REST v3 kliens (`@kg/woo-client/rest`) `server-only`: a Trigger.dev buildben a célzott
  `bundler/server-only-stub.ts` esbuild-plugin oldja fel üres modulra (`trigger.config.ts`), a vitestben alias
  (`vitest.config.ts`). Globális `react-server` feltétel szándékosan nincs: az a `react-dom/server`-t is az
  RSC-változatra oldaná, és eltörné a KG-85 React Email renderelését.

### Nyitott pontok és élesítési feltételek

- **`GET /documents/vendor/{vendor_id}` nem-találat:** a 3.0.14 séma ehhez a végponthoz nem ír 404-et (csak
  200/400/401/402/422/429/500). A kód a 404-et tekinti „nincs ilyen számla”-nak; a valódi nem-találati kódot és a
  duplikált `vendor_id` elutasítását a KG-83 sandbox-próba dönti el. Ez élesítési feltétel.
- **Riasztás:** most `console.error` (`reportTaskFailure`, PII nélkül, hibakóddal); a Sentry-bekötés a KG-88.
  A „hibánál riasztás” elfogadási feltétel így csak részben teljesül.
- **Könyvelői jóváhagyás kell:** a teljesítés napja = a fizetés napja (Europe/Budapest), és `electronic: false`
  (papíralapú számla PDF-ben, a Billingo alapértéke); az e-számla bevezetése könyvelői döntés.
- **Árva partner:** a partner a `pending` jelölés előtt jön létre (`POST /partners`). Ha utána a Woo-írás vagy a
  POST elbukik, a Billingóban partner marad számla nélkül; ez nem okoz NAV-adatot, de a partnerlista
  takarítását kézzel kell végezni. Minden Trigger.dev-újrapróba új partnert hoz létre, így ugyanarra a vevőre
  duplikált partnerek is keletkezhetnek.
- **„Biztosan nem jött létre” feltételezések:** a kapcsolódás előtti hiba (`BILLINGO.CONNECT_FAILED`), a
  401/402/403 és a 429 után a rendelés `not_created`, és a Trigger.dev újrapróbál. Hogy a Billingo ezeknél valóban
  nem hoz létre dokumentumot, a KG-83 sandbox-próba igazolja; addig a védelem az, hogy minden újrapróba
  `GET /documents/vendor/{vendor_id}` lekérdezéssel indul.
- **`gross_total` a válaszban:** a séma szerint nem kötelező. Ha az éles válasz nem tartalmazza, minden számla
  `invoice_total_mismatch` lesz (fail-closed). A KG-83 sandbox-próba ellenőrzi, hogy megjelenik-e, és `round: none`
  mellett a tételek összege-e.
- **Elbukott ellenőrzésű számla:** `invoice_cancelled` vagy `invoice_total_mismatch` után minden futás (a kézi
  újrapróba is) riaszt, és nem kér linket. A `vendor_id` foglalt marad, új számla erre a rendelésre nem állítható ki;
  a kézi rendezés a KG-82 runbookjában lesz.
- **Sorosítás és PDF-várakozás:** a task `concurrency.total: 1`-gyel teljesen sorosított. Hogy a `wait.for`
  (0/15/60/120 s a PDF-linkre) felszabadítja-e a helyet, élő Trigger.dev-en nem ellenőrzött; ha nem, egy számla
  legfeljebb kb. 195 s-ig tartja fel a következőt (kb. 4 számla/perc felső korlát), ami a mostani volumenhez elég.
- **Best-effort `not_created` jelölés:** ha a jelölés Woo-írása elbukik, az újrapróba `pending`-et lát, és a
  biztosan nem létrejött esetből is `invoice_uncertain` lesz (kézi újrapróba kell). Konzervatív, szándékos.
- **Leképezési korlátok:** a 0 Ft-os tétel, amelyhez a Woo nem ad adósort, `INVOICE.MAPPING_FAILED`; az ÁFA-kulcs
  kizárólag a `tax_lines[].rate_percent`-ből jön (mentességi kódok, pl. AAM, TAM, nem képezhetők).
