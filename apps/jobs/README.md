# apps/jobs - Trigger.dev háttérjobok

Trigger.dev v4 (`@trigger.dev/sdk`) háttérjobok lapos szerkezetben (nincs UI, FSD nem kell):

| Mappa / Fájl | Tartalom |
|---|---|
| `trigger.config.ts` | Trigger.dev projektkonfiguráció és retry-szabályok |
| `src/trigger/` | task-definíciók (`brand-heartbeat.ts`, `reindex-search.ts`, `issue-invoice.ts`) és központi életciklus-hookok (`init.ts`); vékonyak, a domaint és az adaptereket rakják össze |
| `src/domain/` | tiszta függvények és portok: env-séma (`env.ts`), idempotencia és heartbeat (`heartbeat.ts`), hibakód-katalógus (`errors/`), számlázás (`invoice/`: Billingo-port, Woo → számla leképezés, kiállítás) |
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

## Számlázás (`issue-invoice`, ADR-0015)

- Indítás: `triggerIssueInvoice({ brandId, orderId })`, kulcs `issue-invoice:<brand>:<orderId>`. A fizetett
  rendelés webhookjának bekötése a taskra még nincs kész (külön ticket).
- Konfiguráció: a brand-config `billingo: { apiKeyEnv, blockId }` blokkja; a kulcs értéke (pl.
  `BILLINGO_GAMER_API_KEY`) csak a Trigger.dev env-ben. Billingo-konfiguráció nélküli brandre a task
  `JOB.CONFIG_MISSING`-gel leáll (fail-closed).
- Idempotencia: a Trigger.dev kulcs mellett a Billingo `vendor_id` = `kg-<brand>-<orderId>`. Minden kiállítás
  előtt `GET /documents/vendor/{vendor_id}`, és a `POST /documents` előtt a rendelés-meta `kg_invoice_status`
  értéke `pending`. Bizonytalan POST után újra a `vendor_id` dönt; ha az is bizonytalan, `invoice_uncertain`
  jelölés, belső rendelés-megjegyzés és nem újrapróbálható `INVOICE.UNCERTAIN` (riasztás az `onFailure` hookból).
- Kimenet a Woo rendelés-metában: `billingo_document_id`, `billingo_invoice_number`, `billingo_public_url`,
  `kg_invoice_status` (`pending` / `issued` / `invoice_uncertain`).
- Kézi újrapróba (a Billingo felületének ellenőrzése után): `triggerIssueInvoiceManualRetry({ brandId, orderId,
  retryId })`, vagy a Trigger.dev dashboardon a task futtatása `{ "brandId", "orderId", "manualRetry": true }`
  payloaddal. Dupla számlát ekkor is a `vendor_id` ellenőrzés zár ki. Sztornó csak kézzel (runbook: KG-82).
- Leképezés: tételek kedvezmény előtti bruttó egységáron, kuponok negatív tételként (egy ÁFA-kulcsnál
  kuponónként, vegyes kulcsnál kulcsonként), szállítás és díjak külön tételként; az ÁFA-kulcs a Woo
  `tax_lines[].rate_percent`-ből. Ha nem állítható elő pontos számla (nincs vagy 0%-os ÁFA-kulcs, eltérő
  végösszeg, nem HUF), `INVOICE.MAPPING_FAILED` és kézi ellenőrzés.
- Tesztek élő Billingo nélkül: `src/adapters/billingo/fake-server.ts` (memóriabeli API v3). A `vendor_id`
  egyediségét és a `GET /documents/vendor` 404-ét feltételezésként modellezi; élő ellenőrzés: KG-83.
- A Billingo-séma forrása: SwaggerHub `Billingo/Billingo` 3.0.14 (a SwaggerHub alapverziója, 2026-12-01).
- A REST v3 kliens (`@kg/woo-client/rest`) `server-only`: a Trigger.dev build `react-server` feltétellel
  (`trigger.config.ts`), a vitest aliasszal (`vitest.config.ts`) oldja fel.
