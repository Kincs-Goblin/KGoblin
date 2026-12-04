# packages/brand-config

Brandenként egy típusos, Zod-dal validált config (`src/brands/<id>.ts`), a `src/index.ts`-ben regisztrálva.
Mezők: `id`, `name`, `domains`, `woo.baseUrlEnv` (csak az env-változó neve), `locale`, `currency`,
`theme` (szín-, radius-, árnyék- és font-tokenek), `texts`, opcionális `email` (logó, hex színek, jogi adat,
elérhetőség a tranzakciós emailekhez; a `@kg/emails` használja; `email.sender`: feladó, reply-to és a Resend-kulcs
env-neve az `apps/jobs` `send-email` taskjához, nélküle nincs küldés), `payments`, `search`, opcionális `pricing`
(árrés, ÁFA, kerekítés; az `apps/jobs` `domain/pricing` használja, alapértékek: `pricingDefaults`), opcionális
`supplierSync` (beszállítónkénti feed-szinkron: kategória- és attribútum-leképezés, „nem elérhető” szabály; az
`apps/jobs` `supplier-feed-sync` használja, hiányában nincs szinkron), opcionális `billingo` (`apiKeyEnv`: a
Billingo-kulcs env-változójának neve, `blockId`: számlatömb; ADR-0015). Titok nem kerül ide; a `pricing` és a
`supplierSync` blokk üzleti adat, kliens-komponens nem kaphatja meg.

- `resolveBrandByHost(host)`: a `proxy.ts` ezzel választ brandet; ismeretlen hostra `undefined` (fail-closed).
- `themeToCssVars(theme)`: a tokenekből CSS-változók; az `apps/web` a brand-layoutban teszi a lapra, a
  Tailwind `@theme` ezekre hivatkozik.
- A fontot az app tölti be (`next/font`), a brand csak a kulcsot választja (`fontKeys`).

Mezők és új brand checklistje: `.agents/skills/kg-architecture/references/multi-brand.md`.
A gamer brand felületi témájának leírása (színek, betűk, elemek, olvashatóság): `docs/brand/web-theme.md`.
