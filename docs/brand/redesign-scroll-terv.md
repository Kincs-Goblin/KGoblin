# Redesign 2.0 - „Tekercs” koncepció (terv)

- Állapot: első megvalósítás a `redesign-scroll` ágon (váz, tokenek, fontok, fejléc, hero, kártyák, lebegő tárgyak,
  szikrák; ADR-0020, ADR-0021). Ticket: nincs (később). Ág: `redesign-scroll` (friss `origin/demo`-ból).
- Dátum: 2026-12-04
- Előnézet: `https://kincsgoblin-redesign-scroll.devdemos.workers.dev` (még nem létezik, lásd 6. pont)

## 1. A koncepció röviden

Az oldal egy régi, végiggördülő pergamentekercs: a tartalom egy világos, öregített pergamenoszlopon fut, felül és
alul feltekert tekercsvéggel. Az oszlop két oldalán sötét faberakásos (intarziás) panel keretezi a lapot, mint egy
könyvállvány vagy egy asztallap. A lap fölött és mögött vörös (rubin) és kék (zafír) kövek lebegnek, görgetéskor
parallaxszal mozdulnak, és szekcióváltáskor „begurulnak” a képbe. A hangulat a D&D-szubkultúra kézikönyveit
és kalandmodul-lapjait idézi: akvarellfoltba olvadó illusztrációk, kiskapitális bordó címek, tintás keretek.

A referenciák (Casebook, Mage Rage, Explosive Ruby, Sapphire of Quiet Judgement, Hearthstone, PHB 2024, Explorer's
Guide to Wildemount) **csak hangulat- és arányreferenciák**: kontúrvastagság, rétegzés, keret- és kártyalogika.
Belőlük semmi nem kerül át (kép, keret, betű, oldalelrendezés, név); minden grafika saját, Kittl-ben készül.

## 2. Rögzített döntések

| # | Döntés | Indoklás |
|---|---|---|
| D1 | A Kittl csak tervezőeszköz; a kész grafikák exportálva, optimalizálva a repóba kerülnek (`apps/web/public/brands/gamer/scroll/`), a brand-config hivatkozik rájuk | Futásidőben nincs Kittl-függőség, verziózott, a `cache.kittl.com` URL-ek nem jelennek meg a lapon |
| D2 | Kittl team: **KincsGoblin** (`cmx2d7o7p8snr0hbneopd8vhd`) | Közös hely mindkét fejlesztőnek. A POD-grafikák maradnak a Mark's Teamben (`grafika` skill) |
| D3 | Betűk: legfeljebb két család, címek **Cinzel** (a logó és a hero-cím is), szöveg **Alegreya** (serif, dőlttel); a Cinzel Decorative 2026-12-06-tól nem használt | OFL, `next/font/google` (ADR-0004); könyvszerű, a kézikönyv-hangulathoz illik, ékezetekkel jó |
| D4 | Új skill: **`kg-brand-design`** (web-arculat és Kittl-munkafolyamat) | Új brandnél is újrahasznosítható; a `grafika` skill marad a POD-é |
| D5 | Külön ág (`redesign-scroll`) és külön Worker (`kincsgoblin-redesign-scroll`), az ADR-0019 (redesign 1.0) mintájára | A demótól és a redesign 1.0-tól függetlenül nézhető |
| D6 | Alapág: friss `origin/demo` | A 2.0 más koncepció (világos pergamen), nem kell az 1.0 döntéseit visszabontani; az 1.0 hasznos részei célzottan jönnek át |
| D7 | Termékkártya = **mágikus tárgy-lap** | Kép akvarellfoltba olvadva, kiskapitális bordó név, dőlt alcím (ritkaság + kategória), ár |
| D8 | Mobilon visszafogott díszlet | Oldalsó fapanel csak `xl`-től, mobilon vékony faperem; mobilon 2-3 kő; az animációk a rendszer mozgásbeállításától függetlenül futnak (ADR-0022) |
| D9 | Modern, széles elrendezés | Folyékony pergamenoszlop, widescreenen kb. 1720 px-ig, a faoszlopok rés nélkül a pergamenhez simulnak; képre írt nagy hero, bento-rács a kategóriáknak, 3-4 oszlopos termékrács, ragadós, görgetésre összehúzódó és elrejtőző fejléc haladásjelzővel. A fejléc maga a felső tekercs: a papírhenger vízszintesen ismétlődik, sárgaréz végek nélkül, a végei az oszlopok mögé futnak. A pergamen a két oszlop között a lap tetejétől az aljáig kitölti a teret |
| D10 | Gazdagabb mozgás | Tekercsnyitás betöltéskor, szavanként belépő hero-cím, hero-parallax, felszálló szikrák (canvas, csak desktopon), lépcsőzetes előtűnés, kurzorra billenő tárgylapok fénnyel, körbefutó fény a legendás kereten, kirajzolódó elválasztók; a lebegő tárgyak a pergamen belső margójában, egérrel kitérnek, kattintásra felvillannak és szikráznak; két animált inline SVG (arkán rúnakör a hero mögött, kirajzolódó tinta-aláhúzás a címek alatt). Mind `transform`/`opacity`/`clip-path`/`stroke-dashoffset`; csökkentett mozgásnál sem kapcsol ki (ADR-0022) |

## 3. Vizuális rendszer

### 3.1 Rétegek

```mermaid
flowchart TB
    L0["0. Faberakás-panelek (bal, jobb)<br/>fixed, xl-től, nem mozog"] --> L1
    L1["1. Hátsó kőréteg<br/>kicsi, elmosott kövek, lassú parallax"] --> L2
    L2["2. Pergamen-oszlop<br/>a tartalommal együtt gördül; felső és alsó tekercsvég"] --> L3
    L3["3. Tartalom<br/>fejléc, szekciók, kártyák"] --> L4
    L4["4. Első kőréteg<br/>néhány nagyobb kő a pergamen szélén, gyorsabb parallax"]
```

- A fejléc (fapalló sárgaréz szegecsekkel, görgetéskor elrejtve, az 1.0 `hide-on-scroll` logikája szerint) nem
  kerülhet `transform`-os ős alá, különben a `sticky` megszakad. A parallax-rétegek ezért a tartalom testvérei,
  nem szülői.
- A kőrétegek `pointer-events: none`, `aria-hidden`, és nem takarhatnak interaktív elemet (az első réteg csak a
  pergamen szélén, a margóban él).

### 3.2 Színek (javaslat; a végleges OKLCH a `gamer.ts`-ben, mérés után)

A kiindulópont a `style-bible.md` palettája (antik arany, mana-kék, rubin, tusfekete), pergamenre hangolva.

| Szerep | Token | Hex (kb.) | Megjegyzés |
|---|---|---|---|
| Pergamen alap | `background` | `#EBDDBF` | a tile textúra alapszíne is |
| Sötétebb pergamen | `card`, `muted` | `#E0CDA4` | kártya, panel, beviteli mező |
| Tinta (szöveg) | `foreground` | `#2B1D14` | cél: 12:1 feletti kontraszt |
| Halvány tinta | `muted-foreground` | `#5C4632` | cél: 7:1 felett |
| Címtinta (bordó) | új: `heading` | `#6B1E1A` | kiskapitális címek |
| Fő gomb (rubin) | `primary` / `primary-foreground` | `#9E1B32` / `#F6EBD3` | krém felirat, kovácsolt aranykeret |
| Zafír (mana) | `mana`, `secondary` | `#1F4FA8` | másodlagos kiemelés, linkek hoverje |
| Antik arany | `gold`, `bronze` | `#B8862B` / `#7A5A2A` | csak keret és díszítés, szövegként a pergamenen nem (alacsony kontraszt) |
| Tintakeret | `border` | `#7A5A3A` | |
| Fa | `surface-wood`, `surface-wood-dark` | `#4A2E1B` / `#2A1810` | oldalsó panelek, fejléc, lábléc |
| Ritkaság | `rarity-*` | sötétített változatok | a mostani ritkaságszínek pergamenen nem olvashatók: badge-ben sötét szöveggel, keretben telítetten |

Szabály: rubin = cselekvés (fő gomb, kosár), zafír = információ és másodlagos kiemelés, arany = keret. A
ritkaságszínek nem lehetnek gombszínek. Minden aktív szöveg WCAG AA (4,5:1, nagy betűnél 3:1) a ténylegesen mögötte
lévő textúrán mérve, a pergamen legsötétebb foltján is.

### 3.3 Tipográfia

- Két betűcsalád, nem több: Cinzel és Alegreya; monospace sincs (azonosítók a szövegfonttal, `tabular-nums`).
- Hero-cím és logó: Cinzel 900.
- Szekció- és oldalcímek: Cinzel 700, bordó (`heading`), alatta vékony tintás díszvonal (SVG ornamentum).
- Kártyacím: Cinzel 700, kisebb méret, ritkaságszínű díszvonallal.
- Folyószöveg, ár, űrlap: Alegreya 400/500/700; dőlt 400 a tárgy-alcímekhez („Ritka tárgy - kártyajáték”).
- Gombfelirat: Cinzel 700, enyhe betűritkítással.
- Olvashatóság: a legkisebb szöveg 13px (`text-xs`), a pecsét 12px nagybetűs; nincs áttetsző szöveg, a tiltott
  elem felirata is olvasható (áthúzás, szaggatott keret vagy fakítás, nem eltüntetés). Szakaszcím fölött nincs kis felirat (eyebrow).
- `fontKeys` bővül: `cinzel-decorative`, `alegreya`. Az `alegreya-sans` és az `inter` marad (más brandeknek).

### 3.4 Keretek, gombok, kontúr

- Kontúrlogika a referenciák alapján: kívül 2px tintabarna, belül 1px antik arany, sarkokban SVG-ornamentum
  (Kittl-ben rajzolt, vektorizált). Két keretvariáns: `frame-ink` (pergamenen) és `frame-brass` (fán).
- Fő gomb: tömör rubin, krém Cinzel-felirat, 2px aranykeret, belső felső fény; hoverre a kő „felizzik”
  (box-shadow és fényesség, nem méretváltás); lenyomva 1px-et süllyed. Fókusz: zafír gyűrű (jól látszik
  pergamenen és fán is).
- Másodlagos gomb: átlátszó, tintakeretes, bordó felirat. Ghost és link: bordó tinta, aláhúzás hoverre.
- Badge és ritkaság: viaszpecsét-szerű kör vagy szalag, saját SVG.

### 3.5 Termékkártya (mágikus tárgy-lap)

```
┌─ tintakeret + sarokdísz ───────────────┐
│  [termékkép akvarell-maszkkal,         │
│   a széle a pergamenbe olvad]          │
│  ◆ ritkaság-pecsét a bal felső sarokban│
│ TERMÉK NEVE (Cinzel, bordó)            │
│ Ritka tárgy - kártyajáték (dőlt)       │
│ ─ ritkaságszínű díszvonal ─            │
│ 12 990 Ft            [rubin kosárgomb] │
└────────────────────────────────────────┘
```

- A Woo-termékképek gyakran fehér hátterűek: az akvarell-maszk (`mask-image`, saját SVG/PNG) eltünteti a
  téglalapszélt, a kép tartalmát nem módosítjuk.
- A legendás tárgynál a sarokdíszben lassú fény fut (csak `opacity`/`transform`).
- A kártya hover-billenése (meglévő `card-motion`) marad, a tokenek szerint.

### 3.6 Mozgás (Motion, a meglévő tokenekkel)

| Elem | Mozgás | Megvalósítás |
|---|---|---|
| Kövek görgetéskor | parallax: hátsó réteg ~0,15, első réteg ~0,35 sebességarány | `useScroll` + `useTransform`, csak `transform` |
| Kövek nyugalomban | lassú lebegés (y ±6px, forgás ±3°, 6-9 s, elcsúsztatott fázis) | CSS `@keyframes` (olcsó, kompozitor) |
| Kövek belépése | szekció láthatóvá válásakor oldalról begurul és megáll (`spring.gentle`) | `whileInView`, `once: true` |
| Tekercs nyitása | betöltéskor a felső tekercsvég lefelé „letekeredik” (csak díszítő réteg) | `scaleY` + `clip-path` a díszen; a tartalom azonnal látható (LCP nem vár rá) |
| Szekciók | a meglévő `Reveal` | változatlan |

- ADR-0022: a mozgás a `prefers-reduced-motion` beállítástól függetlenül fut (`MotionConfig
  reducedMotion="never"`, a CSS-ben nincs reduced-motion ág), és az oldalon nincs kikapcsoló.
- Darabszám: desktopon legfeljebb 8-10 kő két rétegben, mobilon 2-3. Elmosás nincs futásidőben (a hátsó kövek
  előre elmosott képként jönnek Kittl-ből), `will-change: transform` csak a kőrétegen.
- A kő-réteg kliens-komponens, az oldalak RSC-k maradnak (ADR-0004).

## 4. Grafikák Kittl-ben (asset-lista)

| Asset | Darab | Formátum, méret | Kittl-lépések |
|---|---|---|---|
| Pergamen tile (varratmentes) | 1-2 | WebP, 1024×1024, ismétlődő | generálás → (upscale) → export |
| Pergamen szél (szakadt, égett perem) | bal, jobb | WebP átlátszóval, 256×2048, függőlegesen ismétlődő | generálás → háttéreltávolítás |
| Felső és alsó tekercsvég (feltekert papír + farúd) | 2 | WebP átlátszóval, 2400×320 | generálás → háttéreltávolítás → upscale |
| Faberakás-panel (oldalsó) | 1 (tükrözve) | WebP, 512×1024, függőlegesen ismétlődő | generálás → export |
| Rubin kő | 3-4 változat | WebP átlátszóval, 512×512 (+ elmosott hátsó változat) | generálás → háttéreltávolítás (enhanced) |
| Zafír kő | 3-4 változat | mint fent | mint fent |
| Kőszilánkok, szikrák | 6-8 | WebP vagy SVG, kicsi | generálás → háttéreltávolítás / vektorizálás |
| Sarokdíszek, elválasztó ornamentumok | 4-6 | SVG (1-2 szín, `currentColor`-ra átírva) | generálás → vektorizálás (ingyenes) |
| Akvarell-maszk a termékképhez | 2-3 | SVG vagy PNG maszk | generálás → vektorizálás |
| Hero-illusztráció (goblin kincsestára, rubin és zafír kövekkel) | 1 | WebP, 2400×1200 (+ mobil kivágás) | generálás → upscale |
| Kategória-illusztrációk, üres állapot, 404 | kategóriánként 1 | WebP átlátszóval | generálás → háttéreltávolítás |

Stílus-kulcsszavak (a `kg-brand-design` skillbe kerülnek): hand-painted fantasy RPG sourcebook illustration,
watercolor and ink, aged parchment, warm candlelight, antique gold filigree, deep ruby red and sapphire blue
gems, no text, no logos, no existing game characters. A POD `style-bible.md` cel-shaded stílusa **nem** a web
stílusa; a kettő közös pontja a paletta és a KincsGoblin karakter.

Folyamat:

```mermaid
flowchart LR
    A["Prompt a skill sablonjából"] --> B["Kittl: 2-4 változat<br/>(KincsGoblin team)"]
    B --> C{"Jóváhagyás<br/>(ember)"}
    C -- nem --> A
    C -- igen --> D["Háttéreltávolítás / vektorizálás / upscale"]
    D --> E["Export PNG / SVG"]
    E --> F["Optimalizálás WebP (+AVIF), méretre vágás"]
    F --> G["apps/web/public/brands/gamer/scroll/"]
    G --> H["brand-config: theme.assets"]
    H --> I["BrandThemeStyle: CSS-változók"]
```

- Elnevezés: `public/brands/<brand>/<téma>/<fajta>-<név>.webp`, pl. `scroll/gem-ruby-1.webp`.
- A forrásokat (Kittl projekt-ID, upload-ID, prompt, dátum) egy `apps/web/public/brands/gamer/scroll/manifest.json`
  rögzíti, hogy egy grafika újragenerálható és visszakereshető legyen.
- Méretkeret: az első képernyő díszítő grafikái együtt 400 KB alatt; egy kő 40 KB alatt.

### 4.1 Próbakör (2026-12-04, Mark's Team)

A koncepció-maketthez 12 grafika készült a Mark's Teamben (240 token, a felhasználó jóváhagyásával, mert a
KincsGoblin teamben nincs token). Csak szöveges prompt, referenciakép nélkül. Modellek: Nano Banana 2.1 2K
(textúrák, oszlop, hero, gerenda, tárgylapok), GPT Image 2.5 Flare-HQ átlátszó háttérrel (kövek, tekercsvég,
elválasztó). Upload-ID-k:

| Asset | Upload-ID |
|---|---|
| pergamen | `cmx98bolb000000ilphxgkacw` |
| faragott oszlop | `cmx98bqvt000100ilz8xh69vh` |
| tekercsvég | `cmx98bt5i000200ilnny6mk7x` |
| rubin | `cmx98bvc2000300il2v7d12dw` |
| zafír | `cmx98bxg6000400ild2na1i1r` |
| kőcsoport | `cmx98bzgz000500il1j5zjd9g` |
| hero | `cmx98c25p000600ilh9qoq186` |
| elválasztó | `cmx98c4i1000700ile05adidd` |
| fejléc-gerenda | `cmx98c6tk000800ilr2q0nzyb` |
| tárgylap: kocka | `cmx98c95p000900ilqmq7sg22` |
| tárgylap: paklidoboz | `cmx98doeu000000ilrypoxln1` |
| tárgylap: törpe miniatúra | `cmx98dqlk000100il7q049dsn` |
| életerő-bájital | `cmx99b6yg000000ilbp0a6xd2` |
| mana-bájital | `cmx99b8mi000100il7advuboz` |
| kettős bájital | `cmx99bb4u000200il7io47d46` |
| szívrubin | `cmx99bd3n000300ily8uawoiw` |
| briliáns zafír | `cmx99bf94000400il5tppj06p` |
| rubin d20 | `cmx99bh4h000500il1xoxedqt` |

Animált tárgyak (2026-12-05 óta: alapkép WebP + szikrapontok JSON-ban, HTML-elemként kompozitált CSS-animációval,
lásd `kg-brand-design`; az alábbi leírás az első, SVG-s változaté): a lebegő tárgyak képbe égetett kis fénypontjait egy szkript kivágja (kapcsolódó foltok az
átlátszósági maszkon; a helyüket a környező derengés színével tölti ki), és önálló `.svg`-t készít: beágyazott WebP
alapkép + a pontok SVG-körökként, CSS-animációval (sodródás, pislákolás; ADR-0022 óta csökkentett mozgásnál sem áll le).
Képenként 4-25 pont, egy fájl 58-169 KB. A végleges körben a szkript a repóba kerül (dev-only, a képoptimalizálás
eszközdöntésével együtt, lásd 11. pont), vagy a Kittl-ben pontok nélkül generált tárgyakhoz kódból rajzolt pontok jönnek.

Döntés a próbakör után: elmosott (homályos) hátsó kőréteg nincs. Helyette egy éles réteg többféle lebegő tárggyal:
kövek, életerő- és mana-bájitalok, d20.

Tanulságok a végleges körhöz: az oszlop fejezetre, illesztett törzsre és talpra szeletelve varrat nélkül ismétlődik;
a pergamen függőleges tükrözéssel lesz varratmentes, de 497 KB, ezt csökkenteni kell; a makett tárgylap-képeinek
papírszéle `mix-blend-mode: multiply`-jal olvadt a pergamenbe. A webshopban ez nincs: a multiply a ruhák színét
torzítja (a fehér ruha átlátszónak hat), ezért a termékkép fehér hátterű, keverés nélkül (docs/brand/pod-teszt-katalogus.md).

## 5. Kód: rétegenkénti munkalista

**`packages/brand-config`**
- `fontKeys`: `cinzel-decorative`, `alegreya`.
- Új színtoken: `heading` (a többi meglévő tokenre képezhető).
- Új opcionális `theme.assets` mező: `parchment`, `parchmentEdge`, `scrollTop`, `scrollBottom`, `woodPanel`,
  `gems.ruby[]`, `gems.sapphire[]`, `productMask`. Szűk séma: csak `/brands/<id>/...` alatti `.webp|.avif|.png|.svg`
  útvonal. Opcionális, így más brand (és egy régi config) változatlanul működik.
- `gamer.ts`: új tokenek, fontok, assetek; a redesign-scroll Worker hostja a `domains` listába.
- Tesztek: séma (érvénytelen asset-útvonal elutasítva), host-feloldás az új hostra.

**`apps/web/src/app`**
- `theme/fonts.ts`: Cinzel Decorative, Alegreya.
- `theme/brand-theme-style.tsx`: az assetekből CSS-változók (`--asset-parchment: url(...)`); teszt.
- `styles/globals.css`: pergamen-felület, `frame-ink`, `frame-brass`, ornamentum-segédosztályok, lebegés
  keyframe-ek; `color-scheme: light` (űrlapelemek).
- `layouts/brand-layout.tsx`: a tekercs-váz (fapanelek, pergamenoszlop, kőrétegek) köré.

**`apps/web/src/shared/ui`**
- `scroll-shell/` (pergamenoszlop, tekercsvégek, fapanelek; RSC), `motion/parallax-gems.tsx` (kliens),
  `ornament/` (SVG-díszek), `button.tsx` variánsok, `badge.tsx` (pecsét), `card.tsx` keret.

**`apps/web/src/widgets`**
- `header`: fapalló, sárgaréz, rubin aktív menüpont; görgetéskor elrejtés (az 1.0 `hide-on-scroll` logikája
  célzottan átvéve, tesztjével).
- `footer`: alsó tekercsvég alatt fa lábléc.
- `cart-drawer`: pergamen panel fakerettel.

**`apps/web/src/entities/product`**
- `product-card.tsx`: tárgy-lap elrendezés, akvarell-maszk, ritkaság-pecsét; `rarity-badge.tsx`; meglévő tesztek
  igazítása (`getByRole`, ha a kártya kétszer renderelődik).

**`apps/web/src/pages`**
- `home`: hero (Kittl-illusztráció, Cinzel Decorative cím, rubin CTA), szekcióelválasztók, kövek szekciónként.
- `catalog`, `product`, `cart`, `checkout`, `search`, `order-received`, `error`, `not-found`: tokenekből
  automatikusan átállnak; kézzel csak ahol saját sötét felületet feltételeznek.

**`packages/emails`**: a levelek dizájnja nem változik, de az `email-brand.ts` a **sötét** palettát a téma
tokenjeiből számolja (`background`, `card`, `card-foreground`, `primary` stb.), a fontot pedig a `fontStacks`
térképből. Ezért: a `fontStacks` megkapja az új font-kulcsokat (különben a typecheck elbukik), és a `gamer.ts`-be
`email.colors.dark` felülírás kerül a mai sötét értékekkel, hogy a sötét módú levél ne váljon pergamenszínűvé.
A snapshot-tesztek ezt igazolják.

**Infrastruktúra (`apps/web/wrangler.jsonc`, `docs/process/infrastructure.md`)**: lásd 6. pont.

**Dokumentáció és skillek**
- `docs/adr/0020-kittl-web-grafika.md`: Kittl mint design-asset forrás (web és POD), a futásidejű függetlenség,
  team-felosztás, licenc- és IP-szabályok.
- `docs/adr/0021-redesign-scroll-elonezet-worker.md`: az új Worker és a megszüntetése.
- `kg-stack`: két új sor (Grafikai eszköz: Kittl; Frontend előnézet: redesign-scroll), „Utolsó módosítás”.
- `AGENTS.md`: „Stack röviden” (Kittl), Skillek táblázat (`kg-brand-design`), repo-térkép (`public/brands/`).
- Új skill: `.agents/skills/kg-brand-design/SKILL.md` + `.claude/skills/kg-brand-design/SKILL.md` mutató
  (+ `.agents/workflows/` mutató, ha a többi skillnek is van). Tartalom: mikor; források (`web-theme.md`,
  `style-bible.md`); Kittl-szabályok (team, tokenellenőrzés generálás előtt, változatok és jóváhagyás, sosem
  hotlink); prompt-sablon és stílus-kulcsszavak; asset-fajták és méretek; export, optimalizálás, elnevezés,
  manifest; regisztrálás a brand-configban; kontrasztmérés; IP-szabályok.
- `kg-architecture` multi-brand „Téma”: mutató a `kg-brand-design`-ra és a `theme.assets` mezőre.
- `grafika` skill: egy mondat, hogy a webes grafika a `kg-brand-design`-ban van.
- `docs/brand/web-theme.md`: a 2.0 téma leírása (a tokenek forrása a `gamer.ts`).
- `docs/process/agent-adapters.md`: a Kittl MCP bekötése eszközönként (eszközfüggő részlet, ADR-0006).

## 6. Előnézeti Worker (az ADR-0019 mintájára)

- `wrangler.jsonc` `env.redesign-scroll`: név `kincsgoblin-redesign-scroll`, saját KV, D1
  (`kg-web-redesign-scroll-tags`), Durable Object, `WORKER_SELF_REFERENCE`, rate-limit namespace `1003`, a demóval
  azonos `vars` (fixture-mód, noindex).
- Külön Workers Builds trigger a `redesign-scroll` ágra, `build:cf --env redesign-scroll` és
  `deploy:cf --env redesign-scroll`.
- Host a gamer brand `domains` listájában: `kincsgoblin-redesign-scroll.devdemos.workers.dev`.
- **A Cloudflare-erőforrások létrehozása (KV, D1, Worker, trigger) külső írás: lépésenként a te jóváhagyásoddal.**
- Megszüntetés: ha a 2.0 a demóra kerül (vagy elvetjük), a Worker, a KV, a D1, a trigger, az `env` blokk és a
  host törlendő.

## 7. Ütemezés (commitok a `redesign-scroll` ágon)

1. **F0 - Alapok:** ADR-0020, ADR-0021, `kg-stack`, `AGENTS.md`, `kg-brand-design` skill, Worker-konfig;
   Cloudflare-erőforrások jóváhagyással. Ettől kezdve minden push kimegy az előnézetre.
2. **F1 - Tokenek és fontok:** paletta, fontok, kontrasztmérés; az oldal már „pergamenes”, grafika nélkül is
   használható (CSS-tartalék).
3. **F2 - Kittl-grafikák:** a 4. pont listája, jóváhagyási körökkel; manifest.
4. **F3 - Váz:** tekercsoszlop, tekercsvégek, fapanelek, fejléc, lábléc.
5. **F4 - Kövek és parallax.**
6. **F5 - Komponensek:** gombok, keretek, badge, termékkártya, kosárpanel.
7. **F6 - Oldalak:** home hero, a többi oldal átnézése.
8. **F7 - Ellenőrzés és review:** 9. pont; független AI review; utána döntés a demóra vitelről (PR, ticket).

## 8. Peremesetek és kockázatok

- **Kontraszt a textúrán:** a pergamen foltos; a mérés a legsötétebb foltra megy. Ha nem fér bele, a szöveg
  mögé egyszínű pergamenréteg kerül.
- **Ritkaságszínek pergamenen:** a mostani világos ritkaságszínek nem olvashatók; sötétített változat kell, és a
  badge szövege sötét marad.
- **`sticky` és `transform`:** a parallax nem kerülhet a fejléc fölé (lásd 3.1).
- **`background-attachment: fixed`:** iOS Safariban nem működik megbízhatóan; a fapanel ezért `position: fixed`
  elem, nem fixed háttér.
- **Hosszú oldalak:** a pergamen tile varratmentességét 3×3-as rácsban ellenőrizni kell, különben görgetéskor
  csíkozódik.
- **LCP és CLS:** a díszítő réteg abszolút pozicionált, méretezett, lazy (a hero-illusztráció kivétel, az
  `priority`); a tekercsnyitás animációja nem késlelteti a tartalmat.
- **Woo-termékképek fehér háttérrel:** az akvarell-maszk kezeli; a kép tartalmát nem módosítjuk.
- **Overlayek:** dialog, sheet, dropdown, toast pergamen alapon fakerettel; a `sonner` saját témája igazítva.
- **Világos téma:** `color-scheme: light`; a böngésző űrlapelemei és görgetősávja ehhez igazodik.
- **E-mailek:** az `email-brand.ts` a sötét levélpalettát a téma tokenjeiből számolja; a világos tokenek
  felülírás nélkül pergamenszínű „sötét módot” adnának. Kezelés az 5. pontban (`email.colors.dark`, `fontStacks`).
- **ADR-számütközés:** a `demo`-n a 0019 a POD-backup, a `redesign` ágon a 0019 az előnézeti Worker. A 2.0 a 0020-at
  és a 0021-et veszi; a `redesign` ág ADR-jét a demóra vitelkor át kell számozni (külön jelzés, nem ennek a munkának
  a része).
- **Két redesign egyszerre:** az 1.0 és a 2.0 ugyanazokat a fájlokat írja (`gamer.ts`, `globals.css`, kártya,
  fejléc); csak az egyik mehet a demóra, a másik ágát akkor le kell zárni.
- **Kittl-token:** a KincsGoblin teamben most 0 token van (a Mark's Teamben 14 135). Amíg nincs token, csak a
  vektorizálás és a standard háttéreltávolítás fut; a generálás blokkolt.
- **Licenc és IP:** a Kittl AI-képek kereskedelmi felhasználását a KincsGoblin team csomagjának feltételeiben
  ellenőrizni kell (nyitott). A Kittl könyvtári illusztrációi és fontjai nem kerülnek nyersen a webre. A D&D-
  kiadványok és a referenciaképek csak hangulatreferenciák: nincs belőlük kivágás, keret- vagy oldalmásolat, és
  „D&D”, „Dungeons & Dragons” név vagy védett jel nem kerül a lapra.

## 9. Ellenőrzés (kész állapot)

- `pnpm turbo run typecheck lint test build` zöld; új tesztek: brand-config séma (`theme.assets`),
  `BrandThemeStyle` asset-változók, fejléc-elrejtés.
- Playwright smoke desktopon és mobilon, plusz egy reduced-motion futás (az animációk ott is futnak, ADR-0022).
- Kontrasztmérés minden szövegszínre a textúrán, az eredmény a `web-theme.md`-be.
- Böngészős végigkattintás a redesign-scroll Workeren (Chrome), GIF-fel: home, katalógus, termék, kosár, pénztár.
- Teljesítmény: Lighthouse mobil, LCP és CLS a demóhoz képest nem romolhat érdemben; a díszítő grafikák mérete a 4.
  pont keretén belül.
- A jelentés kimondja, mit nem próbáltunk (pl. valódi Woo-adat, iOS Safari).

## 10. Tudatosan kihagyva

- Új brand, többnyelvűség, e-mail-redesign.
- WebGL, 3D, hang, egérkövető effektek.
- Sötét/világos témaváltó (a 2.0 egy, világos téma).
- Kittl Brand Kit weboldalból (a demo még az 1.0 előtti sötét témát mutatná); helyette a skill prompt-sablonja.
- Futásidejű Kittl-hivatkozás és kép-CDN változtatás (az ADR-0013 marad).
- A termékfotók átszerkesztése Kittl-ben.

## 11. Nyitott kérdések

1. Token a KincsGoblin Kittl teamre: ki és mikor teszi fel? Addig F2 blokkolt (F0, F1 és a váz CSS-tartalékkal
   haladhat).
2. Optimalizálás eszköze: a Kittl csak PNG/JPG-t exportál; a WebP/AVIF-hez vagy dev-only `sharp` szkript kell
   (új csomag, `kg-stack` sor), vagy kézi konverzió. Javaslat: dev-only `sharp` szkript.
3. A Kittl kereskedelmi licence a KincsGoblin team csomagjában.
4. Jira-ticket a munkához (a demóra vitel előtt kell).
