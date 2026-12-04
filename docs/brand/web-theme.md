# KincsGoblin webshop - felületi téma (gamer brand)

A gamer brand webes felületének kinézete és szabályai. Az értékek forrása a
`packages/brand-config/src/brands/gamer.ts` (OKLCH tokenek); az itteni hex értékek csak tájékoztatók (tervezéshez,
Kittl-hez). Ha a kettő eltér, a `gamer.ts` az irányadó. A pólógrafikák stílusa külön: `style-bible.md`.

## Hangulat

Sötét, kékesfekete alap meleg lámpafényekkel, vékony hajszálkeretek, a ritkaság a keretek halvány fényében
látszik. Referencia: sötét kávézós-kocsmás webdizájn, faltól falig érő hero képpel, amely a fejléc mögé és a
termékek mögé is benyúlik, és ködösen beleolvad a háttérbe.

## Színek

| Szerep | Token | Hex (kb.) | Használat |
| --- | --- | --- | --- |
| Háttér | `background` | `#111418` | Az oldal alapja, a hero alja ebbe olvad |
| Kártya, panel | `card` | `#181c21` | Termékkártya, kosárpanel, összesítő |
| Szöveg | `foreground` | `#ece4d2` | Folyószöveg, ár, kártyacím |
| Címek | `.text-engraved` | szinte fehér krém | Hero, szekció- és oldalcímek |
| Halvány szöveg | `muted-foreground` | `#c5bdb0` | Leírás, segédszöveg, menü |
| Fő gomb | `primary` / `primary-foreground` | `#d4aa60` / `#1f1306` | Antik sárgaréz, sötét felirattal |
| Kiemelt címrész, ikonok | `primary-soft` (a `primary` világos, tompa változata) | `#b29b74` | A hero-cím kiemelt része (`texts.heroTitleAccent`) |
| Borostyán kiemelés | `gold` | `#e7aa5b` | Kedvezmény, linkek hoverje, lapozó aktív oldala |
| Keret | `border` | `#393e43` | Hajszálkeret mindenhol |
| Ritkaság | `rarity-common` / `-rare` / `-epic` / `-legendary` | `#dad7d0` / `#4ba3f7` / `#be6df2` / `#ffa538` | Csak keretfényben és badge-ben |
| Hiba, elfogyott | `destructive` | `#f75e54` | |

A ritkaságszínek nem szerepelhetnek gombon vagy általános kiemelésként, hogy a jelentésük egyértelmű maradjon. A
fő gomb színét ezért választottuk tompa sárgaréznek: rokon a lámpafényekkel, de nem téveszthető össze a legendás
borostyánnal.

## Betűk

- **Címek:** Oswald (kondenzált, verzális), `font-heading`. A hero-címben egy rész kiemelést kaphat.
- **Szöveg, kártyacímek, gombok:** Alegreya Sans, normál írással; a gomb és a kártyacím nem verzális.
- Az Alegreya Sans 400/500/700 súllyal töltődik be; `font-extrabold` helyett `font-bold`.

## Elemek

- **Keretek:** 1px hajszálkeret (`frame-gold`), sima felületek, fa- és kőtextúra nélkül.
- **Ritkaság-keret:** `frame-rarity` + `data-rarity`: a keret mindig halványan dereng a ritkaság színében, hoverre
  erősödik; a legendás kártya keretén lassú fény fut körbe. A gyakori tárgy semleges, fény nélkül.
- **Termékkártya:** kép (ritkaság-badge-dzsel), név, kétsoros rövid leírás, készlet, alul elválasztó vonal után
  balra az ár (krém, félkövér), jobbra tömör sárgaréz kosár-ikongomb. Változatos terméknél az ikon a
  változatválasztóra visz.
- **Gombok:** fő gomb tömör sárgaréz, másodlagos gomb átlátszó, krém kerettel; a CTA-k nyilat kaphatnak.
- **Hero:** saját, Kittl-lel generált háttérkép (`apps/web/src/pages/home/ui/hero-gamer.webp`), nem termékfotó és
  nem védett játék-asset. A kép a fejléc mögött indul, a kiemelt termékek mögött halványul el; a fejléc a lap tetején
  áttetsző, görgetéskor sötétedik.

## Olvashatóság

Minden aktív szöveg legalább WCAG AA kontrasztú (4,5:1, nagy betűnél 3:1) a ténylegesen mögötte lévő háttéren,
a hero képét is beleértve. A redesign mérésekor minden aktív szöveg 5,4:1 felett volt, a fő gomb felirata 6,3:1
felett. Új színnél vagy háttérnél ezt újra mérni kell.
