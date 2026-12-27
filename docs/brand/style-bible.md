# KincsGoblin — Style Bible (Core + Season 1 Drop)

## 1. Márka, kollekció és pozicionálás

- **Márka / webshop:** KincsGoblin
- **Induló kollekció:** Core + Season 1 Drop
- **Gyártási mód:** Első oldali (`front-only`) nyomatok (magas árrésű induló fázis)
- **Alapanyag-szint:** Heavy-weight (200–240+ g/m²) prémium pólók és hoodie-k
- **Tematika és hangulat:** Prémium fantasy-streetwear, amely önironikus gamer poénokra, ikonikus tárgyakra és a KincsGoblin karakter-univerzumára épül. Nem „gyerekes” rajzfilmfigura vagy olcsó merch — utcán és munkahelyen is büszkén hordható, karakteres, felnőtt streetwear esztétika.

---

## 2. Style Fixing (Kittl MCP kötelező stílus-kulcsszavak)

Minden képgenerálási promptnak tartalmaznia kell az alábbi vizuális irányelveket:

- **Fő stílus:** `bold inked sketch & cel-shaded comic streetwear style`
- **Vonalvezetés és forma:** `clean sharp vector edges, bold closed outlines, 100% solid opaque fills`
- **Arányok:** karakteres, vagány streetwear arányok, határozott sziluett
- **Kompozíció:** `one single focal point, dynamic asymmetrical pose, readable silhouette, large simple shapes, detail only at the focal point, generous negative space`
- **Generálási háttér:** `completely flat plain light grey background`, a figurák közti résekben is. A krém kontúr ettől jól elválik; krém
  vagy fehér háttérnél a kivágás beleharap a kontúrba.
- **Szöveg:** `no text` (a feliratot a 6. pont szerint szedjük).

---

## 3. sRGB Színpaletta (5 fő szín) és Ruha Alapszínek

### Grafikai színpaletta (telt, magas kontrasztú sRGB)

| Szerep | Szín | Megjegyzés |
|---|---|---|
| Karakter és fantasy tónusok | **Mély smaragd / zsályazöld** (`#1F6E4A` / `#4E7A5B`) | Elsődleges karakter- és természeti tónus |
| Kiemelések, érmék, keretek | **Antik / ragyogó arany** (`#D4A024` / `#F2C14E`) | Loot, keretek, hangsúlyos elemek |
| Gamer fények, bájitalok, HUD | **Elektromos mana-kék** (`#1E90FF` / `#00B4D8`) | Magas kontrasztú éles fények (átmenet nélkül!) |
| Ritka loot, részletek | **Rubinvörös / bíbor** (`#B81D3A` / `#8C1D40`) | Másodlagos hangsúlyos elemek |
| Kontúrok és éles árnyékok | **Mély antracit / tusfekete** (`#141619` / `#1C1F24`) | Vastag kontúr és kemény cel-shaded árnyék |
| Külső kontúr, felirat, csont, papír | **Krém** (`#EAE4D7`, feliratnál `#FBF4E2`) | A legvilágosabb szín; tiszta fehéret nem használunk |

Darabonként 2-3 szín uralkodik és egy hangsúly van, a poén helyén. A palettán kívüli szín (pl. a nekromanta lilája) darabonként
egy lehet, ha a szereplőt az teszi felismerhetővé.

### Printify ruha alapszínek

- **Fekete** (`Black`)
- **Sötétszürke / antracit** (`Charcoal` / `Pepper`)
- **Törtfehér** (`Off-white` / `Natural`)

> **Kontraszt-szabály sötét anyagra (kétváltozatos export):**
> - **Világos alapokra (`Off-white / Natural`):** keret nélküli, tiszta karakter- és tárgy-sziluett.
> - **Sötét alapokra (`Black / Charcoal / Pepper`):** éles, 100%-osan tömör kontrasztos külső keret (törtfehér `#EAE4D7` vagy antik arany `#D4A024` sticker-kontúr) **vagy** képregény-panel / címer háttér, hogy a tusfekete haj, az árnyékok és a sötét kiegészítők is tűélesen elváljanak a textiltől. A világos kontúr csak az egész grafika külső szélén fut, belül, az egymást fedő elemek és a felirat körül nincs.

---

## 4. Printify DTG / DTF Nyomdatechnikai Szabályok

- **100% tömör (opaque) kitöltés:** Kizárólag telt, nem áttetsző színek és éles cel-shaded árnyékok használhatók.
- **Világosság sötét ruhán:** az alapszín fekete, ezért a főszereplő nagy felületei világosak vagy közepesek legyenek (világos acél,
  meleg fa, csont, világos szövet). Fekete ruhás alak fekete pólón eltűnik, azt a külső kontúr sem menti meg.
- **A poén helye** (az a tárgy, arc vagy mozdulat, amitől a vicc érthető) világos vagy élénk színű, és a grafika területének legalább
  kb. 8%-a. Próba: 150 px széles, szürkeárnyalatos képen is az első három észrevett dolog között van.
- **Vonal és folt nyomtatott méretben (300 DPI):** a kép értéséhez szükséges vonal legalább 2 pt (0,7 mm, 8 px), önálló folt és rés
  legalább 1 mm (12 px). Ennél finomabb satírozás lehet, de poént nem hordozhat, mert elveszhet.
- **Kevés részlet:** legfeljebb 3-5 elem, és csak a fókuszban van belső rajz. A promptba: `few scratches and hatching lines, large
  clean areas, thick ink lines`.
- **Külső krém kontúr:** a grafika szélességének 1-1,5%-a, nyomtatva legalább 2 mm.
- **Fekete a fekete ruhán:** a fekete festék fekete anyagon elütő foltként látszhat. Ezért két fájl készül: az egyik mindenhova jó, a
  másikon (`-fekete-ruhara`) a fekete részek átlátszóak, ott maga a póló adja a feketét. Hogy melyik szebb, azt próbanyomat dönti el.
- **SZIGORÚAN TILOS:** félátlátszó füst, köd, ragyogás (`soft outer glow`), elmosódott árnyék (`drop shadow`), vignette vagy félig áttetsző színátmenet (mert sötét textilen fehér alapozó-hibát okoz).
  Két tömör szín közti átmenet nyomtatható lenne, de a rajzstílusunk kemény élű, ezért azt sem használjuk.
- **Leadott fájl:** egy álló PNG, `4500 × 5100 px` (15" × 17"), 300 DPI, sRGB-profillal, minden képpont vagy teljesen átlátszó, vagy
  teljesen tömör, körben legalább 60 px üres széllel.
- **Termékenkénti nyomatméret:** a gyártó sablonja szerint a csapat kicsinyíti ebből a fájlból. A most használt termékek méretei:
  `docs/brand/pod-pipeline-overview.md` 3. pont. Felnagyítani tilos.

A vonalvastagság forrása a Threadless DTG-útmutatója (legalább 2 pt vonal, 18 pt szöveg, fekete festék fekete pólón):
https://artistshopshelp.threadless.com/article/942-designing-for-dtg-printing. A többi érték házi irányszám. Mindet az első
próbanyomat után, a nyomdával egyeztetve kell véglegesíteni.

---

## 5. Karakter / Motívum Biblia (KincsGoblin Univerzum)

### Központi kabalafigura: a KincsGoblin
- **Szerep a kollekcióban:** A goblin nem kötelező szereplő. Csak azokon a darabokon jelenik meg, ahol a poén róla szól (lop, kapzsi, gyűjtöget, alkudozik); máshol a témához illő szereplő (lovag, varázsló, törpe, sárkány, szörny) vagy egy ikonikus tárgy a főszereplő. A közös rajzstílus, a paletta és a humor minden darabon egységes. A lenti jegyek akkor kötelezőek, ha a goblin a képen van.
- **Típus és arányok:** Felnőttesebb, fél-stilizált dark-fantasy képregény- és streetwear illusztráció (`semi-stylized dark fantasy comic proportions`), nem gyerekes vagy groteszk karikatúra.
- **Vonalvezetés és árnyékolás:** Kézzel rajzolt hatású, organikus, enyhén vázlatos tusvonalak változó vonalvastagsággal (vastag külső kontúrok, finomabb dinamikus vonalkázás a hajban, fülekben és ruharedőkben), kemény élű kétlépcsős cel-shaded árnyékolás (`hard-edged graphic cel-shading`), puha átmenetek nélkül.
- **Arcjegyek és bőr:** Nagyon hosszú, oldalra és felfelé nyúló, enyhén csipkézett hegyes fülek; dús, kócos-hullámos hajtincsek; karakteres orr; hangsúlyos szemöldök; apró hegyes szemfogak. Bőr: tompa olívazöld / zsályazöld tónus, mély antracitszürke és tusfekete árnyékmezőkkel.
- **Arckifejezés:** Szarkasztikus, kissé félrebillentett szemhéjú „laza / veterán gamer / ravasz kincsvadász” tekintet vagy pimasz vigyor.
- **Öltözék:** Laza, modern oversized streetwear kapucnis pulóver (`hoodie`) vagy félig nyitott kincsvadász-mellény, ujjatlan kesztyűvel.
- **Kötelező védjegyek és kiegészítők:**
  - **Túlpakolt loot-hátizsák / övtáska**, amiből antik aranyérmék, egy elektromos mana-kék bájitalos üveg és egy gamer kontroller / D20-as dobókocka lóg ki.

- **Választható kiegészítő - antik arany monokli:** alapesetben nincs rajta, csak akkor, ha a brief kéri. A master
  reference képen rajta van, ezért nélküle a promptba mindig kerüljön be: `no monocle, no glasses, both eyes uncovered`.
  Ha a brief kéri a monoklit, ezt a tiltást cseréld erre: `an antique gold monocle on one eye`.
- **Tilos - párhuzamos csíkok a bakancson:** a három párhuzamos csík az Adidas védjegyére emlékeztet, és a
  modell a master reference bakancsának zöld betétjeiből könnyen ilyet rajzol. A promptba mindig kerüljön be:
  `no parallel stripes on the boots`; ha mégis megjelenik, kézi retussal kell eltüntetni.

### Hol van a master reference

- Drive: `8-referencia/core-season-1-drop/master-reference.png`; helyben `assets/master-reference.png` (gitbe nem kerül).
- Kittl, a „KincsGoblin's Team” csapatban: `cmy62rm7d7mt30haj517mab7f` (monoklis eredeti), `cmxzfo3ps000000il98stzfpg` (monokli
  nélkül, alapesetben ezt add be).

### Master Reference Prompt-kulcsszavak
```text
semi-stylized dark fantasy comic character illustration, expressive hand-drawn inked sketch line art with varied line weight, dramatic hard-edged cel-shaded shadows, muted sage-olive goblin skin with deep charcoal shadows, very long notched pointed ears, messy wavy hair, sarcastic half-lidded eyes, tiny sharp fangs, no monocle, no glasses, both eyes uncovered, wearing an oversized streetwear hoodie and a loot backpack with gold coins and a blue mana potion, bold closed outlines, 100% solid opaque fills, isolated on flat solid background, no parallel stripes on the boots, no soft glow, no gradients
```

### Ikonikus tárgyak / szimbólumok (karakter nélküli darabokhoz)
- Kincsesláda, D20-as kocka, mana-bájital, érme, kard, pajzs, tolvajkulcs, térkép: ugyanazzal a vastag tusvonalas, kemény élű
  rajzstílussal és palettával, mint a kabalafigura. A fogas láda (mimic) szürke zónás, előbb nézd meg az `rpg-lexikon.md` 1. pontját.

---

## 6. Betű és felirat

- **Házi betű: Caprasimo** (Google Fonts, SIL Open Font License 1.1): https://fonts.google.com/specimen/Caprasimo. Ez adja a kövér,
  lekerekített talpú, régies hangulatot, amelyet a korábbi feliratokon a képgenerátor rajzolt. Egy darabon ez az egyetlen betű.
- **A Caprasimóban nincs Ő és Ű.** Ilyen szót ne tegyél a feliratra; ha a poén csak azzal működik, a betűről a felhasználó dönt.
- Csupa nagybetű, valódi aposztróf (`’`). Legfeljebb 5 szó, legfeljebb 2-3 sor.
- **Méret:** a nagybetűk nyomtatva legalább 12 mm magasak, a felirat a grafika magasságának legfeljebb harmada.
- **Szín:** krém vagy arany. Két sornál a csattanó a nagyobb és a krém.
- **Kontúr:** fekete, a betűmagasság 8-12%-a. A betűk közti rés fekete, a külső krém kontúr a képpel közös.
- **Elhelyezés:** a felirat és a rajz egy tömb: az alak a feliraton áll, ül, vagy kicsit rálóg, de **egyetlen betűt sem takar ki**.
  Ne minden darabon legyen ugyanott (`otlet-es-kritika.md` 3.).
