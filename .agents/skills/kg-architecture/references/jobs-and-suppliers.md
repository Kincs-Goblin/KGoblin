# Háttérjobok és beszállítók (`apps/jobs`)

Trigger.dev taskok, lapos szerkezetben (UI nincs, FSD nem kell):

```
apps/jobs/src/
  trigger/     task-definíciók: vékonyak, összerakják a domaint és az adaptereket
  domain/      tiszta függvények és portok (interfészek): leképezés, árazás, diff, hibakódok
  adapters/    külső rendszerek a portok mögött: suppliers/<név>, woo, billingo, meilisearch, resend, meta
```

## Tervezett taskok

| Task | Indító | Mit csinál |
|---|---|---|
| `supplier-feed-sync` | ütemezett, brandenként és beszállítónként | feed letöltése → Zod → leképezés → SKU szerinti diff → Woo batch upsert (REST v3) → reindex → revalidálás |
| `forward-order` | Woo webhook: fizetett rendelés | rendelés továbbítása a beszállítónak, a beszállítói azonosító visszaírása a Woo-rendelésbe |
| `sync-order-status` | ütemezett vagy beszállítói webhook | szállítási státusz és csomagkövetési szám visszaírása, email a vásárlónak |
| `issue-invoice` | Woo webhook: fizetett rendelés | Billingo-számla API v3-mal (`vendor_id` idempotenciával), számlalink visszaírása a rendelésbe |
| `send-email` | rendelés-események | `@kg/emails` regiszter (`renderEmailTemplate` → tárgy, HTML, plain-text) → Resend, `send-email:<brand>:<típus>:<referenceId>` kulccsal (KG-85) |
| `send-order-confirmation` | Woo webhook: fizetett rendelés | `{ brandId, orderId }` → rendelés a Woo REST v3-ból → `order-confirmation` sablon → Resend; állapot a `kg_email_order_confirmation` rendelés-metában (KG-86) |
| `reindex-search` | termékváltozás | Meilisearch-dokumentum frissítése a brand indexében |
| `merchant-feed` | ütemezett | Google Merchant feed generálása brandenként |
| `meta-capi` | rendelés-események | szerveroldali Purchase esemény, `event_id` a pixel-dedupához |

## Szabályok

- **Idempotencia:** minden task idempotencia-kulccsal indul, brand-előtaggal: `forward-order:<brand>:<orderId>`.
  Ugyanaz a webhook kétszer érkezik → egyszer fut le.
- **Pénz- és rendelésmozgásnál nincs vak újrapróba.** Ha a beszállítói API válasza bizonytalan (időtúllépés
  a küldés után), a rendelés `forward_uncertain` állapotba kerül, riasztás megy, és kézi ellenőrzés vagy
  kézi újrapróba következik. Biztosan meg nem történt hívásnál (pl. kapcsolódási hiba) mehet az automatikus
  újrapróba backoff-fal.
- **Port + adapter + fake:** minden beszállító ugyanazt a `SupplierPort`-ot valósítja meg (`fetchCatalog`,
  `placeOrder`, `getOrderStatus`). A tesztek és a lokális fejlesztés a fake adapterrel futnak; a valódi
  beszállítót lokálisan csak kifejezett kérésre hívjuk.
- **Stabil kulcs:** a beszállítói SKU vagy EAN köti össze a feedet és a Woo-terméket (Woo meta mezőben:
  `_kg_supplier` + `_kg_supplier_sku`, mellette `_kg_ean`, amit a kg-headless `gtin`-ként is ad).
- **Feed-szinkron (`supplier-feed-sync`, `KG-70`):** brandenként és beszállítónként a brand `supplierSync` blokkja
  szerint; törlés nincs, a 0 készletű vagy eltűnt termék „nincs készleten” vagy piszkozat (a szinkron által
  piszkozatba tett terméket `_kg_supplier_unavailable` jelöli, csak azt teszi vissza közzétettre). Meglévő terméknél
  csak az árat, a készletet, az EAN-t és az elérhetőséget írja; a nevet, a kategóriát, az attribútumot és az akciós
  árat a bolt gondozza. Reindex: a módosult termékekre batchenként `reindex-search`; storefront-revalidálás: a REST-írás
  által kiváltott Woo `product.*` webhook. Brand+beszállító szerint sorosítva fut; a bizonytalan batch-írás
  (időtúllépés) és a Woo-válaszból hiányzó `_kg_*` meta nem újrapróbálható hiba (`CATALOG_SYNC.*`), mert a vak retry
  duplikált terméket hozhatna létre.
- **Árazás:** a beszállítói árból az eladási árat a `domain/pricing` számolja (árrés, kerekítés), és a Woo-ba
  már a végleges ár kerül. A frontend nem számol árat. Egész (minor unit, bázispont) aritmetika, float nélkül; a
  config a brand `pricing` blokkja. Akciós ár csak `0 < akciós < normál` esetén megy a Woo-ba (a kg-headless
  Omnibus-feltétele); az ártörténetet és a 30 napos legalacsonyabb árat a kg-headless vezeti mentéskor.
- **Feed-minőség:** a hibás sorokat ne dobd el csendben; összesítő riport a futás végén (hány új, módosult,
  kihagyott, és miért), Sentry-figyelmeztetés küszöb felett.
- A titkok (beszállítói API-kulcs, Woo consumer secret, Billingo-kulcs) a Trigger.dev env-ben vannak, nem a
  kódban.

## Billingo

A számlázás a Trigger.dev `issue-invoice` taskjában fut (`apps/jobs/src/trigger/issue-invoice.ts`, adapter:
`apps/jobs/src/adapters/billingo/`, logika: `apps/jobs/src/domain/invoice/`; `KG-80`), a Billingo API v3-mal
(ADR-0015); Woo Billingo-plugint nem használunk. Részletek és meta-kulcsok: `apps/jobs/README.md`.

- **Idempotencia és bizonytalan eset:** Trigger.dev kulcs (`issue-invoice:<brand>:<orderId>`) és Billingo `vendor_id`
  egyedi kulcs (`kg-<brand>-<orderId>`); bizonytalan `POST /documents` válasz után előzetes ellenőrzés a `GET /documents/vendor/{vendor_id}`
  végponton. Ha maga a `vendor_id` lekérdezés is hibás vagy bizonytalan, nincs vak automatikus újralétrehozás:
  a rendelés `invoice_uncertain` állapotba kerül, riasztás megy, és kézi ellenőrzés következik.
  A task rendelésenként sorosított (`concurrencyKey` `<brand>:<orderId>`, `concurrency: { perKey: 1, total: 1 }`),
  mert a Billingo séma a `vendor_id` egyediségét nem írja elő.
- **Céges adatok és tételek:** a Woo REST v3-ból beolvasott `kg-headless` HPOS-mezőkkel (`_billing_is_company`,
  `_billing_company_name`, `_billing_tax_number`), a kedvezményeket negatív tételként átadva.
- **Kimenet és hibakezelés:** a `billingo_document_id` és a PDF/elérési link visszaírása a Woo-rendelésbe;
  aszinkron PDF-generálásnál késleltetett újrapróba; brandenként `billingo.blockId` és `billingo.apiKeyEnv` a
  `packages/brand-config`-ban, a kulcs értéke pedig a Trigger.dev env-ben (`KG-16`).
- **Sztornó:** csak kézi művelettel történhet (Billingo felületen vagy külön admin parancsból), vak automatikus
  sztornó nincs.

## Email (Resend)

A `send-email` task (`apps/jobs/src/trigger/send-email.ts`, `adapters/resend/`, `domain/email/`; KG-85):

- **Sablon:** az `@kg/emails` `emailTemplates` regisztere (email-típus → props-séma, tárgy, sablon). Új email-típus
  (KG-86) új regiszterkulcs; a kulcs az idempotencia-kulcs része, kiadott kulcsot ne nevezz át.
- **Feladó:** a brand-config `email.sender` (`name`, `address`, `replyTo`, `apiKeyEnv`); nélküle nincs küldés
  (fail-closed). A Resend-kulcs brandenként külön env-változó a Trigger.dev env-ben.
- **Idempotencia és bizonytalan eset:** a Trigger.dev kulcs és a Resend `Idempotency-Key` fejléc ugyanaz
  (`send-email:<brand>:<típus>:<referenceId>`, a Resend 24 óráig dedupál). Automatikus újrapróba csak biztosan el
  nem ment levélnél (kapcsolódási hiba, 429, 409 `concurrent_idempotent_requests`); küldés utáni időtúllépés és 5xx
  `EMAIL.SEND_UNCERTAIN`, riasztás és kézi újraküldés (`triggerSendEmailManualRetry`), amely csak operátori
  megerősítéssel indul (a Resend-kulcs 24 óra után lejár); a Replay-futás nem küld.
- **Payload:** titok (pl. jelszó-visszaállító token) soha nem kerülhet a payloadba; rendelés-emailnél csak
  hivatkozás (`orderId`), a címzettet a task a Woo-ból olvassa (KG-86). A regiszter `serverOnly` típusait
  (rendelés-emailek, jelszó-visszaállítás) a `send-email` payloadból nem fogadja el; ezeket saját, szerveroldalon
  betöltő task küldi (pl. `send-order-confirmation`).
- **PII:** címzett, tárgy, tartalom és kulcs nem kerül logba és hibaüzenetbe; a Resend hibaüzenetéből csak a gépi
  `name` mezőt olvassuk.
- **DNS:** brandenként SPF, DKIM, DMARC a `docs/process/email-dns.md` szerint; a beállítás külső művelet.

## Meilisearch

Brandenként egy index (`products_<brand>`). A dokumentum a Store API termékadataiból készül (név, slug, ár
minor unitban, kategóriák, attribútumok, készletjelzés, kép). A keresés kizárólag a Next.js BFF-en keresztül
megy: a böngésző nem kap keresőkulcsot, a BFF szerveroldalon indexre korlátozott search-only kulcsot használ,
az admin kulcs pedig csak a jobokban van. A kereső saját Docker konténerként fut majd a backend VPS-en
belső/védett Cloudflare Tunnel mögött (ADR-0012).
