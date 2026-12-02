# packages/emails

React Email sablonrendszer (KG-84): közös brand-layout, HTML + plain-text render, előnézeti szerver. A csomag
csak renderel; a küldés (Resend) az `apps/jobs` `send-email` taskjában van (KG-85). Helyének indoklása:
`.agents/skills/kg-architecture/references/placement.md` → „Email-sablonok”.

- **`resolveEmailBrand(brand)`:** a brand-configból a layout bemenete. A sötét paletta a téma `oklch()`
  tokenjeiből hexre számolódik (a levelezőkliensek nem ismerik az `oklch()`-t), a világos semleges alap a téma
  elsődleges színével. Nem konvertálható token (pl. `turn`, `none`, `rgb()`) hibát dob, nem esik csendben
  alapszínre. A `brand.email` blokk (logó, `colors.light`/`colors.dark`, `legal`, `contact`) opcionális:
  logó nélkül a brand neve a fejléc, jogi adat nélkül a lábléc csak a webshop linkjét és a `footerNote`-ot mutatja.
- **`EmailLayout`:** fejléc (logó vagy név, a webshopra linkelve), tartalomkártya, lábléc jogi adatokkal és
  elérhetőséggel. Világos alap inline stílusban; `prefers-color-scheme: dark` blokk a brand sötét palettájával;
  600 px-es fluid konténer, keskeny kijelzőn kisebb margó. Minden inline színes elemhez `kg-*` osztály és sötét
  szabály tartozik; a teszt szerkezetileg ellenőrzi.
- **`EmailHeading`, `EmailText`, `EmailButton`:** a layout palettáját használó tartalom-elemek; sablonban
  saját szín helyett ezeket használd. Az `EmailButton` csak abszolút `https:`, `mailto:` vagy `tel:` linket fogad
  el, más sémánál a render hibát dob.
- **`renderEmail(element)`:** `{ html, text }`; a plain-text ugyanabból a sablonból készül (az előnézeti sor
  kimarad belőle). Nem logol, mert a sablonadat személyes adatot tartalmazhat.
- **`NoticeEmail`:** minta sablon a rendszerhez; a konkrét tranzakciós sablonok a KG-86-ban készülnek.
- **`emailTemplates` és `renderEmailTemplate(type, brand, props)`:** bővíthető típus-regiszter (KG-85): email-típus →
  props-séma (Zod), tárgy és sablon. A `send-email` task (`apps/jobs`) ezen át renderel; ismeretlen típusra vagy
  hibás propsra nem dob, hanem okot ad vissza (hibás propsnál csak a mezők útvonalát, értéket nem). Új típus
  (pl. a KG-86 sablonjai) új kulccsal kerül a regiszterbe; a kulcs az idempotencia-kulcs része, ne nevezd át.
  Szabályok minden típusra: a props-ban **titok nem lehet** (a Trigger.dev payloadjában tárolódik; jelszó-visszaállító
  tokent a task állítja elő), rendelés-emailnél csak hivatkozás jön; a tárgy egy sor, legfeljebb 150 karakter; a
  render determinisztikus (nincs aktuális idő vagy véletlen, különben a Resend 409-et ad ugyanarra a kulcsra); a típus
  az eseményt jelöli, a `notice` csak minta. A `notice` linkje nem tartalmazhat query stringet vagy fragmentet.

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
