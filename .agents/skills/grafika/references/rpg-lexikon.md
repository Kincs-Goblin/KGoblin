# RPG vizuális lexikon és licencszabályok

Közös referencia minden KincsGoblin-grafikához: pólógrafika (`grafika`) és webes díszítő grafika. Generálás előtt a promptot, generálás után a képet ehhez mérjük (`kep-ellenorzes.md`).
Az RPG-ből vett elem csak akkor kerülhet a grafikára, ha a játékos szemével is hibátlan, és jogilag szabad.

## 1. Licenc és szellemi tulajdon (elsőbbséget élvez mindennel szemben)

A grafikán **nem lehet licenckötelesnek tekintett vagy harmadik fél jogával védett elem**. Kétség esetén nem
kerül rá, és a felhasználó (jogi kérdésben a tulajdonos) dönt. A képet a modell generálja, de a felelősség a miénk:
a modell gyakran magától is véd elemet rajzol, ezért ezt minden képen ellenőrizni kell.

### Tilos

- **Védjegy és név:** kiadó, játék, márka vagy sorozat neve és logója, utalásként is. Például: Dungeons & Dragons,
  D&D, Wizards of the Coast, Magic: The Gathering, Baldur's Gate, Critical Role, Pathfinder, Paizo, Warhammer,
  Games Workshop, World of Warcraft, Blizzard, Diablo, Elden Ring, Dark Souls, The Witcher, Pokémon, Tolkien-nevek
  (hobbit, Gyűrűk Ura, Mordor). A lista nem teljes: minden konkrét kiadóhoz köthető név tilos.
- **Kiadó-specifikus lények és karakterek:** amit egy kiadó talált ki és nem közkincs. Például a D&D saját lényei,
  amelyek nem részei az SRD-nek: beholder, mind flayer (illithid), displacer beast, githyanki, githzerai, carrion
  crawler, umber hulk, yuan-ti, kuo-toa, slaad (a lista nem teljes; ha egy lény az SRD-ben szerepel, akkor is a
  szürke zóna szabálya érvényes). Ide tartozik minden kiadói nevesített szereplő (pl. Drizzt, Strahd, Vecna,
  Elminster), a mitológiai alak kiadói változata (pl. a D&D ötfejű sárkány-Tiamatja) és bármely játék, film,
  sorozat konkrét figurája, felismerhető kinézettel is, név nélkül.
- **Felismerhető kiadói megjelenés:** kiadói kártyakeret, logó-szerű embléma, könyvborító-elrendezés, játék-UI
  (konkrét játék életerő-csíkja, ikonja, tárgy-ablaka), egy kiadó jellegzetes kockadizájnja vagy kockalogója.
- **Más művész stílusa:** a promptban nincs „in the style of <élő művész vagy stúdió>”, és referenciakép sem megy a
  modellnek. Kivétel a saját master reference.
- **Licenc nélküli betű:** a feliratban csak kereskedelmi célra is licencelt betű lehet (OFL, vagy a Kittl-csomag
  kereskedelmi licence, ha azt ellenőriztük). A Kittl könyvtári illusztrációi és fontjai nyersen nem mennek ki.
- **Valós vallási, okkult, politikai jel:** pentagram, fordított kereszt, hexagram, „mindent látó szem”, valós
  rúnaírás (egyes rúnák szélsőséges jelképek is), valós írásrendszer (héber, arab, kínai) díszítő „zagyvaságként”.

### Szürke zóna (csak a felhasználó jóváhagyásával)

Az SRD 5.2.1 (D&D rendszer-referencia) CC-BY-4.0 licencű: kereskedelmi célra használható, de **hivatkozást
kér**, ami pólón nem megoldható, és a védjegyre nem ad jogot. Ezért az SRD-ben szereplő, de a D&D-ből eredő
kifejezést és lényt grafikára csak jóváhagyással, általános formában tesszük:

- alignment-nevek (Lawful Good, Chaotic Neutral, Neutral Evil stb.) és a 3×3-as alignment-rács;
- D&D-eredetű tárgynevek (Bag of Holding, Bag of Devouring, Deck of Many Things);
- a mimic: a „fogas kincsesláda” mára általános fantasy-motívum, de kiadói ábrázolást nem másolunk. A meglévő
  Trust Issues dizájn marad; új grafikára csak jóváhagyással kerül, akkor is, ha a stílus-biblia motívumként említi.

Az SRD-t tényellenőrzésre szabadon használjuk (mit jelent egy fogalom, hogyan néz ki egy általános lény).

### Szabad

- Folklór és mitológia: goblin, ork, troll, sárkány, wyvern, csontváz, szellem, démon (általános), boszorkány,
  varázsló, sárkánykincs.
- Általános fantasy-tárgyak: bájital, tekercs, varázskönyv, pálca, bot, kard, pajzs, érme, drágakő, kulcs, láda.
- Általános játékos-szleng: loot, nat 1, nat 20, crit, AFK, OOM (out of mana), aggro, tank, healer, respawn,
  grind, skill issue, pay to win, dice goblin.
- Poliéder kockák (d4–d20) általános formában, márka- és logó nélkül.

## 2. Kockák

Egy szerepjátékos elsőként a kockát nézi meg. A modell szinte mindig elrontja, ezért mindig nagyítva ellenőrizzük.

| Kocka | Forma | Számok | Szemközti lapok összege |
|---|---|---|---|
| d4 | tetraéder (piramis) | 1–4, csúcson vagy élen olvasva | nem értelmezett |
| d6 | kocka | 1–6, pötty vagy szám | 7 |
| d8 | oktaéder (két összeillesztett piramis) | 1–8 | 9 |
| d10 | ötszögű trapezoéder (deltoid lapok) | 0–9 vagy 1–10 | 9 (0–9) vagy 11 (1–10) |
| d% (százalékos) | mint a d10 | 00, 10, 20 … 90 | 90 |
| d12 | dodekaéder (ötszög lapok) | 1–12 | 13 |
| d20 | ikozaéder (háromszög lapok) | 1–20 | 21 |

- Egy kockán minden szám pontosan egyszer szerepel; a 6 és a 9 jelölt (aláhúzás vagy pont).
- A „90” csak százalékos d10-en létezik, d20-on soha. Betű, kitalált jel vagy torz számjegy nem lehet a lapon.
- A látható lapon egy szám van középen; a szomszédos lapok számai részben, ferdén látszanak.
- A poén a kiemelt lapon: „20” (natural 20, siker) vagy „1” (natural 1, kudarc). A kettő ne keveredjen.
- Kockahalomnál legyen felismerhető a teljes szett (d4, d6, d8, d10, d%, d12, d20), ne csak „húszoldalú-forma”.
- Kockadizájn márka nélkül: nincs kiadói logó a 20-as lapon.

**A d20 számozása.** A szomszédos számok és a körüljárásuk is kötött; a modell a jó számokat is gyakran tükrözve teszi
fel. Szomszédok **az óramutató járása szerint**, a lapra szemből nézve:

| Lap | Szomszédok | Lap | Szomszédok | Lap | Szomszédok | Lap | Szomszédok |
|---|---|---|---|---|---|---|---|
| 20 | 2, 14, 8 | 15 | 5, 12, 7 | 10 | 12, 8, 17 | 5 | 15, 13, 18 |
| 19 | 3, 9, 1 | 14 | 6, 20, 4 | 9 | 11, 19, 6 | 4 | 11, 14, 18 |
| 18 | 4, 2, 5 | 13 | 11, 5, 1 | 8 | 20, 16, 10 | 3 | 16, 19, 17 |
| 17 | 3, 7, 10 | 12 | 15, 2, 10 | 7 | 15, 17, 1 | 2 | 18, 20, 12 |
| 16 | 3, 8, 6 | 11 | 9, 4, 13 | 6 | 16, 14, 9 | 1 | 13, 7, 19 |

**Kötelező nézet:** ha a kiemelt lap a 20 vagy az 1, a kocka pontosan így néz ki (rajz: `d20-referencia.png`):

| Lap helye | az 1 áll egyenesen | a 20 áll egyenesen |
|---|---|---|
| közép, csúcsával felfelé | 1 | 20 |
| bal felül, jobb felül, alul (a közép szomszédai) | 7, 19, 13 | 2, 14, 8 |
| felső szélső lapok, bal és jobb | 17, 3 | 18, 4 |
| oldalsó szélső lapok, bal és jobb | 15, 9 | 12, 6 |
| alsó szélső lapok, bal és jobb | 5, 11 | 10, 16 |

- **A számok állása:** csak a középső áll egyenesen. Minden más szám talpa a közép felé, a teteje kifelé néz, ezért az alsó
  szomszéd fejjel lefelé, az oldalsók elfordulva látszanak.
- Minden látható lapon van szám, a szélsőkön is; egyszerre legfeljebb 10 lap látszik. Ha a modell több vagy torz lapot
  rajzol, az egész kockát cseréld szabályos rajzra.
- Goblinos hátizsákból kilógó, apró kockára is ez érvényes. A `d20-referencia.png`-t add át referenciaként a generálásnál, és
  utána lapról lapra hasonlítsd össze. A hibás kockát a
  `scripts/grafika/d20.py` szabályos rajzával cseréld, ne újragenerálással.
- Más gyártó eltérhet, a spindown (visszaszámláló) kocka pedig sorban számozott; mi ezt a kiosztást használjuk.

## 3. Színkód

| Jelentés | Szín | Megjegyzés |
|---|---|---|
| Életerő (HP), gyógyítás | piros | piros bájital = életerő |
| Mana, varázserő | kék | kék bájital = mana; a stílus-biblia mana-kékje |
| Méreg | zöld, gyakran koponyával | a koponya méreg vagy halál, nem mana |
| Állóképesség | sárga vagy zöld | játékonként változik, inkább kerüljük |
| Ritkaság | gyakori szürke/fehér, ritka kék, epikus lila, legendás narancs/arany | egyezik a weboldal ritkaság-tokenjeivel |

## 4. Lények

- **Goblin:** kicsi, sovány, hosszú hegyes fülek, olív-zsályazöld bőr, ravasz, szarkasztikus. Nincs szarva,
  nincs koponyaarca. **A KincsGoblin kabalafigura** ennek egy állandó változata: kapucnis streetwear
  pulóver, túlpakolt loot-hátizsák, monokli csak a brief kérésére (a pólóstílus részletei a
  `grafika` skill stílus-bibliájában).
- **Hobgoblin, ork:** nagyobb, izmos; az orknak agyarai vannak. Nem goblin.
- **Troll:** nagy, hosszú végtagú, nagy orrú. Nem goblin.
- **Démon:** szarv, karom, gyakran szárny és vörös vagy fekete bőr. Goblinfüllel nem keverjük.
- **Élőhalott:** csont, koponya, rothadás. Az „élőhalott goblin” külön lény, nem a kabalafigura.
- **Mimic:** tárgynak (jellemzően ládának) álcázott lény fogakkal és nyelvvel. Ládát vagy ajtót utánoz, táskát nem.
- **Sárkány:** négy láb és két szárny. A wyvernnek két lába van, a két mellső végtagja a szárny.

Ha egy szereplő több darabon visszatér, mindenhol ugyanaz a lény, ugyanazokkal a jegyekkel. A goblin nem kötelező szereplő (`grafika` skill 9. szabály).

## 5. Tárgyak, anyagok, korhűség

- **Bájital:** üveglombik vagy fiola parafadugóval, színes folyadékkal. Nem műanyag palack, nem csavaros kupak.
- **Tekercs, varázskönyv, pálca, bot:** pergamen, bőr, fa, fém. Nincs rajtuk olvasható szöveg (a modell zagyvaságot ír).
- **Érme:** arany, ezüst vagy réz; dombornyomat korona, goblinfej, kitalált rúna, drágakő. Okkult jel nem.
- **Fény:** fáklya, gyertya, lámpás, varázsfény. Elektromos fejlámpa, villanykörte, kijelző nem.
- **Korhűség:** a fantasy-világ tárgyai középkoriak vagy mágikusak. Modern tárgy (fejlámpa, cargo nadrág, sneaker,
  taktikai kesztyű, bádogbögre, kupakos palack) csak akkor szerepelhet, ha a stílus-biblia kifejezetten előírja: a
  kabalafigura streetwear-pulóvere és a hátizsákjából kilógó gamer kontroller ilyen szándékos kivétel, a környezete nem.

## 6. Poénlogika

- A felirat és a kép tárgya egyezzen: „Gold Digger” aranyat ás, nem kristályt; „Mana Low” kék és szinte üres bájital. A poén viszont a
  kettő közti feszültségből jön: a felirat ne írja le, ami úgyis látszik (`otlet-es-kritika.md` 1.).
- Az alignment-poénhoz cselekedet kell (pl. a goblin kicsinyesen elcsen valamit a csapattól). Ehhez szürke zónás
  jóváhagyás is kell (1. pont).
- A mém pontos formájában: „dice goblin”, „nat 1”, „OOM”. Más világ mémje (pl. a programozós gumikacsa) nem
  RPG-poén, csak ha a brief kifejezetten kéri.
- Új téma nem ismételheti a meglévő dizájnokat: a `ready-for-print/manifest.json` tételeit (Out of Mana, Loot Goblin
  Mode, Trust Issues) és a boltban lévő többit (pl. Over Encumbered, Recharging Mana, Pay to Win).
- Kevert hangulat kerülendő: egy kollekció vagy önironikus játékoshumor, vagy sötét fantasy, nem mindkettő.

## Források

- SRD 5.2.1 (CC-BY-4.0): https://www.dndbeyond.com/srd és https://dnd.wizards.com/resources/systems-reference-document
- Kockák számozása: https://rpg.fandom.com/wiki/Dice
- A d20 kiosztása: EN World (https://www.enworld.org/goto/post?id=5940839), Paizo fórum (https://paizo.com/threads/rzs2rhnh),
  öt valódi kocka fotója a Wikimedia Commonsról és a tulajdonos fotója (2026-12-27); a táblázat számítással is ellenőrzött
- A minta-skillek, amelyekből a módszer jön: `dzhng/skills` `screenshot-critique`, `magichourhq/skills`
  `ai-media-quality-review`, `d123d/dnd-skills` `dnd-5e-srd` (MIT, GitHub)
