# ADR-0019: Ideiglenes redesign-előnézet külön Workeren

- Állapot: elfogadott
- Dátum: 2026-12-04
- Döntéshozók: SMark2256
- Jóváhagyás: SMark2256, 2026-12-04, opciós kérdés válasza az agent-sessionben („Külön Worker”, ág: `redesign`, a
  Cloudflare-lépéseket az agent végzi jóváhagyással); a kérdés szövege a PR-ban
- Ticket: nincs (a redesignhoz még nem tartozik Jira-ticket)

## Kontextus

- A gamer brand vizuális redesignja (sötét alap, vékony ritkaság-keretek, faltól falig érő hero, sárgaréz fő gomb,
  új termékkártya) nagyobb változás, amelyet a demóra kerülés előtt külön URL-en kell megnézni.
- Az ADR-0009 szerint egyetlen demo Worker van (`kincsgoblin`, a `demo` ágról), PR-preview nincs: a Workers
  Builds preview-hostjait a `proxy.ts` nem ismeri (fail-closed 404).
- A Cloudflare verziós előnézeti URL-jei Durable Objectet használó Workerre nem készülnek, a `kincsgoblin` Worker
  pedig használ egyet (OpenNext revalidálási sor, `DOQueueHandler`). Az újabb Workers Previews ezt kezeli, de az
  OpenNext deploy-folyamatával (cache-feltöltés) nem próbáltuk.

## Döntés

- A redesign a `redesign` ágon él (friss `origin/demo`-ból), és egy külön Worker szolgálja ki:
  `kincsgoblin-redesign`, `https://kincsgoblin-redesign.devdemos.workers.dev`, a demo Workerrel azonos személyes
  fiókon.
- Konfiguráció: `apps/web/wrangler.jsonc` `env.redesign` (saját név, KV, D1, Durable Object, `WORKER_SELF_REFERENCE`,
  rate-limit namespace `1002`, a demóval azonos `vars`). A wrangler-környezet a bindingeket nem örökli, ezért mind
  újra szerepel.
- Build és deploy: külön Workers Builds trigger a `redesign` ágra, `pnpm --filter @kg/web build:cf --env redesign`
  és `pnpm --filter @kg/web deploy:cf --env redesign`, a demóval azonos build-változókkal
  (`NEXT_PUBLIC_APP_ENV=demo`, ezért noindex; `KG_STORE_FIXTURES=1`).
- A host a gamer brand `domains` listájába került, így a `proxy.ts` kiszolgálja.
- A `redesign` ág eltér a `KG-<n>` ticketág-szabálytól (ADR-0010): ideiglenes integrációs ág. Ha a redesign kész,
  egy PR-ral kerül a `demo`-ra, a szokásos merge-kapuval.

## Következmények

- A redesign merge nélkül, a demótól függetlenül nézhető és tesztelhető; a két Worker cache-e nem keveredik.
- A `redesign` ágra pusholt minden commit kimegy erre az URL-re CI és review nélkül (a CI csak a `main`-re és a
  `demo`-ra menő PR-okon fut). Az oldal noindex és fixture-adatokkal fut.
- Megszüntetés: a redesign demóra kerülése után törlendő a `kincsgoblin-redesign` Worker, a KV namespace, a D1
  adatbázis (`kg-web-redesign-tags`), a Workers Builds trigger, a `wrangler.jsonc` `env.redesign` blokkja és a
  brand-host.
- Frissítve: `kg-stack` (új sor), `docs/process/infrastructure.md` (Környezetek).

## Mérlegelt alternatívák

| Alternatíva | Miért nem |
| ----------- | --------- |
| A redesign PR-ral egyből a `demo`-ra | Nincs külön URL; a demót a jóváhagyás előtt lecserélné |
| Workers Previews a `kincsgoblin` Workeren (`redesign-kincsgoblin...`) | Kevesebb új erőforrás, de az OpenNext-tel nem próbált, és a build- és deploy-parancsokat át kellene írni |
| Verziós előnézeti URL (`wrangler versions upload --preview-alias`) | Durable Objectet használó Workerre nem készül |
