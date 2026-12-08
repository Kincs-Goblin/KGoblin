---
name: kg-brand-design
description: Webes brand-arculat és brand-grafika a KincsGoblin repóban - Kittl MCP-vel készülő díszítő grafikák (textúra, keret, hero, lebegő tárgyak), export és optimalizálás a repóba, a brand-config theme.assets mezője, tokenek, betűk, kontraszt és IP-szabályok. Használd, ha webes grafikát, hero-képet, textúrát, díszítő elemet kell készíteni vagy cserélni, ha a brand arculatát (színek, fontok, assetek) módosítják, vagy ha új brand kap saját grafikát. A pólógrafika nem ez: arra a grafika skill való.
---

# kg-brand-design

A webes brand-arculat és a díszítő grafikák munkafolyamata (ADR-0020). A pólógrafikák (Printify, POD) külön
skillben vannak: `grafika`. A gamer brand aktuális koncepciója: `docs/brand/redesign-scroll-terv.md`.

## Alapszabályok

1. **A Kittl tervezőeszköz, nem futásidejű függőség.** A kész grafika exportálva a repóba kerül:
   `apps/web/public/brands/<brand>/<téma>/<fajta>-<név>.<webp|svg>`. `cache.kittl.com` URL soha nem kerül a kódba.
2. **Kittl team:** webes grafika a **KincsGoblin** teamben. Generálás előtt nézd meg a token-egyenleget
   (`kittl-get-token-balance`); ha 0, állj meg, és kérdezd meg, hol generálj. Más teamben csak kifejezett
   jóváhagyással.
3. **Előbb kérdezz, aztán generálj.** Mondd el, mit generálnál, hány képet és kb. hány tokenért; generálás után
   mutasd meg az eredményt, és csak jóváhagyás után vidd a repóba.
4. **IP:** referenciaképet (más játék, kiadvány, weboldal) csak hangulatként használunk, a modellnek nem adjuk be.
   Promptban mindig: `no text, no logos, no existing game characters`. Védett név, logó, keret vagy oldalelrendezés
   nem kerül a lapra. A Kittl könyvtári illusztrációi és fontjai nyersen nem mennek a webre.
5. **Betűk:** a webre csak OFL Google Font (ADR-0004, `next/font`). Új font: `fontKeys` (brand-config),
   `apps/web/src/app/theme/fonts.ts`, `packages/emails` `fontStacks`.

## Prompt-sablon (gamer „Tekercs” stílus)

Stílus-kulcsszavak: `painterly digital fantasy illustration, tabletop RPG sourcebook item page, aged parchment,
carved dark walnut with blackened iron and brass rivets, deep ruby and sapphire gems with thin gold facet edges,
ink and watercolor splash fading to paper, warm candlelight, no text, no logos, no existing characters`.

| Fajta | Modell (bevált) | Méret | Megjegyzés |
|---|---|---|---|
| Textúra (pergamen) | Nano Banana 2.1 2K | 1:1 | „seamless tileable, flat lighting, no border” |
| Oszlop, keret | Nano Banana 2.1 2K | 1:4 | „front orthographic, symmetrical, tile vertically” |
| Hero | Nano Banana 2.1 2K | 21:9 | üres sáv a címnek |
| Lebegő tárgy (kő, bájital) | GPT Image 2.5 Flare-HQ | 1:1, `background: transparent` | „isolated object centered” |
| Tárgylap-kép | Nano Banana 2.1 2K | 3:4 | alsó harmad tintafoltba olvad |

## Export és optimalizálás

- WebP, `quality` 62-80; az első képernyő díszítő grafikái együtt 400 KB alatt, egy lebegő tárgy 170 KB alatt.
- **Varratmentesítés:** függőleges textúra az eredeti + függőlegesen tükrözött példány egymás alatt; vízszintes
  henger az eredeti + vízszintesen tükrözött. Oszlop: fejezet, illesztett (azonos sorú) törzs és talp szeletre.
- **Animált tárgy:** a képbe égetett kis fénypontokat kivágjuk (a helyüket a környező derengés színével
  töltjük). Az alapkép külön WebP (`relic-<név>.webp`), a pontok adatai külön JSON
  (`relic-<név>-sparks.json`: hely, méret, színek, sodródás, időzítés); a `FloatingRelics` HTML-elemekként,
  kompozitált CSS-animációval rajzolja ki őket (ADR-0022: a mozgásbeállítástól függetlenül). Képként
  betöltött SVG-be **ne** tegyünk animációt: az sosem kompozitált, minden képkockán a fő szálon festi újra a
  teljes képet és az árnyékszűrőjét (mérve ~150-300 ms/mp üresjáratban).
- A repóban még nincs erre eszköz (ADR-0020, nyitott: dev-only `sharp` szkript vagy kézi lépés); addig helyi
  Pillow/numpy szkripttel, és a forrást a manifestbe írjuk.
- **Manifest:** `docs/brand/assets/<téma>-manifest.json`: fájl, Kittl upload-ID, team, modell, dátum. Nem a
  `public/` alá, mert az publikusan kiszolgálódna.

## Bekötés

1. Fájlok a `public/brands/<brand>/<téma>/` alá (a `proxy.ts` a `/brands/` útvonalat nem írja át).
2. `packages/brand-config/src/brands/<brand>.ts` → `theme.assets` (a séma csak `/brands/<brand>/…` alatti
   `webp|avif|png|svg` útvonalat enged).
3. A `BrandThemeStyle` CSS-változót ad (`--asset-parchment`, `--asset-roll`, `--asset-pillar-*`, `--asset-divider`);
   a hero-kép `next/image`-dzsel, a lebegő tárgyak (`relics[].src` alapkép + opcionális `relics[].sparks`
   JSON) a `FloatingRelics` komponenssel jelennek meg, az opcionális
   `mark` a fejléc és a lábléc márkajele (hiányában a tokenekből rajzolt címer).
4. Tokenek: a felület-tokenek (`surface-wood`, `surface-stone`) világos lapon is világosak legyenek, különben a meglévő
   oldalak szövege olvashatatlan; a sötét anyagot a grafika adja. A Tailwind `dark:` variánsa a brand
   `colorScheme`-jét követi (a `BrandThemeStyle` `data-color-scheme` attribútuma), nem az operációs rendszerét.

## Ellenőrzés

- Kontraszt: minden aktív szöveg WCAG AA (4,5:1, nagy betűnél 3:1) a ténylegesen mögötte lévő felületen, textúrán
  a legsötétebb foltra mérve. Az arany szövegként csak akkor, ha AA-t ad.
- Böngészőben desktop (1600, 2200) és mobil (390) nézet; csökkentett mozgású rendszeren is animál (ADR-0022); a kész-jelentés kimondja, mit nem
  néztél meg.
- E-mail: a téma a levelek sötét palettáját és fontját is befolyásolja; ha a levél nem változhat, `email.colors`
  felülírás kell, és a snapshot-diffet nézd át.
