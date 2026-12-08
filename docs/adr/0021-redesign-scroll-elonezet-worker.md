# ADR-0021: Ideiglenes Tekercs-előnézet (Redesign 2.0) külön Workeren

- Állapot: elfogadott
- Dátum: 2026-12-04
- Döntéshozók: SMark2256
- Jóváhagyás: SMark2256, 2026-12-04, az agent-sessionben („új redesign-scroll branchre menjen, és a workereknél
  ez egy új worker”, alapág: friss `origin/demo`, Worker-név: `kincsgoblin-redesign-scroll`; „hozd létre az új
  branchet, és mehet fel abba az új workerbe”)
- Ticket: nincs (a Redesign 2.0-hoz még nem tartozik Jira-ticket)

## Kontextus

- A Redesign 2.0 („Tekercs”, `docs/brand/redesign-scroll-terv.md`) más koncepció, mint a `redesign` ágon futó
  Redesign 1.0. A demóra kerülés előtt külön URL-en kell megnézni, a demótól és az 1.0-tól függetlenül.
- A `redesign` ág ADR-je (az ott 0019-es számú „Ideiglenes redesign-előnézet külön Workeren”) ugyanezt a mintát
  írja le; a `demo` ágon a 0019-es szám a POD-backupé, ezért ez az ADR a következő szabad számokat veszi.

## Döntés

- A Redesign 2.0 a `redesign-scroll` ágon él (friss `origin/demo`-ból), és egy külön Worker szolgálja ki:
  `kincsgoblin-redesign-scroll`, `https://kincsgoblin-redesign-scroll.devdemos.workers.dev`, a demo Workerrel azonos
  személyes fiókon.
- Konfiguráció: `apps/web/wrangler.jsonc` `env.redesign-scroll` (saját név, KV `kg-web-redesign-scroll-inc-cache`,
  D1 `kg-web-redesign-scroll-tags`, Durable Object, `WORKER_SELF_REFERENCE`, rate-limit namespace `1003`, a demóval
  azonos `vars`).
- Build és deploy: külön Workers Builds trigger a `redesign-scroll` ágra,
  `pnpm --filter @kg/web build:cf --env redesign-scroll` és `pnpm --filter @kg/web deploy:cf --env redesign-scroll`, a
  demóval azonos build-változókkal (`NEXT_PUBLIC_APP_ENV=demo`, ezért noindex; `KG_STORE_FIXTURES=1`).
- A host a gamer brand `domains` listájába került, így a `proxy.ts` kiszolgálja.
- A `redesign-scroll` ág eltér a `KG-<n>` ticketág-szabálytól (ADR-0010): ideiglenes integrációs ág. Ha a 2.0 kész,
  ticketen és PR-on át kerül a `demo`-ra, a szokásos merge-kapuval.

## Következmények

- Minden push a `redesign-scroll` ágra kimegy erre az URL-re CI és review nélkül (a CI csak a `main`-re és a
  `demo`-ra menő PR-okon fut). Az oldal noindex és fixture-adatokkal fut.
- Az 1.0 és a 2.0 ugyanazokat a fájlokat írja (`gamer.ts`, `globals.css`, fejléc, termékkártya); csak az egyik mehet
  a demóra, a másik ágát és Workerét akkor le kell zárni.
- Megszüntetés: a 2.0 demóra kerülése (vagy elvetése) után törlendő a `kincsgoblin-redesign-scroll` Worker, a KV, a D1,
  a Workers Builds trigger, a `wrangler.jsonc` `env.redesign-scroll` blokkja és a brand-host.
- Frissítve: `kg-stack` (új sor), `docs/process/infrastructure.md` (Környezetek).

## Mérlegelt alternatívák

| Alternatíva | Miért nem |
| ----------- | --------- |
| A 2.0 a meglévő `redesign` ágra és Workerre | Összekeverné a két koncepciót; az 1.0 előnézete eltűnne |
| A 2.0 PR-ral egyből a `demo`-ra | Nincs külön URL; a demót a jóváhagyás előtt lecserélné |
| Verziós előnézeti URL (`wrangler versions upload --preview-alias`) | Durable Objectet használó Workerre nem készül |
