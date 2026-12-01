# packages/emails

React Email sablonrendszer (KG-84): közös brand-layout, HTML + plain-text render, előnézeti szerver. A csomag
csak renderel; a küldés (Resend) az `apps/jobs` `send-email` taskjában van (KG-85). Helyének indoklása:
`.agents/skills/kg-architecture/references/placement.md` → „Email-sablonok”.

- **`resolveEmailBrand(brand)`:** a brand-configból a layout bemenete. A sötét paletta a téma `oklch()`
  tokenjeiből hexre számolódik (a levelezőkliensek nem ismerik az `oklch()`-t), a világos semleges alap a téma
  elsődleges színével. A `brand.email` blokk (logó, `colors.light`/`colors.dark`, `legal`, `contact`) opcionális:
  logó nélkül a brand neve a fejléc, jogi adat nélkül a lábléc csak a webshop linkjét és a `footerNote`-ot mutatja.
- **`EmailLayout`:** fejléc (logó vagy név, a webshopra linkelve), tartalomkártya, lábléc jogi adatokkal és
  elérhetőséggel. Világos alap inline stílusban; `prefers-color-scheme: dark` blokk a brand sötét palettájával;
  600 px-es fluid konténer, keskeny kijelzőn kisebb margó.
- **`EmailHeading`, `EmailText`, `EmailButton`:** a layout palettáját használó tartalom-elemek; sablonban
  saját szín helyett ezeket használd.
- **`renderEmail(element)`:** `{ html, text }`; a plain-text ugyanabból a sablonból készül (az előnézeti sor
  kimarad belőle). Nem logol, mert a sablonadat személyes adatot tartalmazhat.
- **`NoticeEmail`:** minta sablon a rendszerhez; a konkrét tranzakciós sablonok a KG-86-ban készülnek.

## Előnézet

```bash
pnpm --filter @kg/emails preview   # http://localhost:3010
```

Az `emails/<brand>/<sablon>.tsx` fájlok a `src/preview/` kitalált mintaadataival renderelnek; minden
regisztrált brandhez kell előnézeti fájl (a teszt ellenőrzi). Valódi vásárlói adat nem kerülhet a mintaadatba
és a snapshotokba.

## Teszt

```bash
pnpm --filter @kg/emails test   # snapshot (HTML + plain-text), kontraszt (WCAG AA mindkét sémán), escape
```

Sablonváltozásnál a snapshotot tudatosan frissítsd (`pnpm --filter @kg/emails exec vitest run -u`), és nézd
át a diffjét.
