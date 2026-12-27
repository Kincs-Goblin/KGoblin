# Generált kép ellenőrzése

Közös lépés minden KincsGoblin-grafikánál (web és póló), a generálás után és a jóváhagyás előtt. A módszer
két nyilvános skillből jön: független második szem nagyított kivágásokkal (`dzhng/skills` `screenshot-critique`) és
követelményenkénti ítélet bizonyítékkal (`magichourhq/skills` `ai-media-quality-review`). A tényanyag az
`rpg-lexikon.md`-ben van.

## 1. Brief előtt: követelménylista

A generálás előtt írd le röviden a kép követelményeit, ezekhez mérünk utána:

- a pontos felirat (betűre), a nyelve;
- a főszereplő (a témához illő alak vagy tárgy; goblin csak akkor, ha a poén róla szól), a kötelező jegyei, és ami nem lehet rajta
  (monokli csak akkor, ha a brief kéri);
- a poén egy mondatban: mit kell a nézőnek megértenie;
- a színkód (pl. mana = kék bájital), a kollekció hangulata;
- a technikai keret (méret, háttér, nyomdai szabály a `grafika` skill és a `docs/brand/style-bible.md` szerint).

A prompt nem tartalmazhat védett nevet vagy élő művész stílusát (`rpg-lexikon.md` 1. pont).

## 2. Saját ellenőrzés kivágásokkal

1. A teljes képet nézd meg eredeti méretben, nem csak előnézetben.
2. Készíts 2-4× nagyított kivágást minden kockázatos részletről: kockák lapjai, felirat, érmék és jelek,
   kezek és ujjak, arc, bájital és dugó, fegyver és markolat, minden kis szöveg vagy jel.
3. Menj végig a lenti ellenőrzőlistán, és minden pontra írj ítéletet bizonyítékkal.

## 3. Független második szem

Egy friss, előzmények nélküli agent-session (más modell ajánlott, nem feltétel) kapja meg a teljes képet és a
kivágásokat, a követelménylistát, és ezt a feladatot:

```text
Független képellenőrzés. Nincs háttérinformációd, csak a mellékelt képeket és követelményeket látod.
Először a teljes képet nézd meg, aztán egyenként a nagyított kivágásokat. Keress konkrét, látható hibát:
kockák formája és számai, felirat helyesírása és olvashatósága, valós vagy okkult jelek, felismerhető
védjegy, logó, kiadói lény vagy karakter, színkód (életerő piros, mana kék), lény-anatómia, kezek,
korhű tárgyak, a cím és a kép összhangja. Ne feltételezd, hogy bármi helyes. Minden hibához írd meg,
hol látod (teljes kép vagy melyik kivágás), és mennyire vagy biztos benne. Ne adj pixelértéket vagy
számot, amit nem tudsz megmutatni.
```

- Ne mondd meg neki előre, milyen hibát vársz: az elfogult szem átsiklik rajta.
- **Kockánál kötelező melléklet** a `d20-referencia.png` és az `rpg-lexikon.md` 2. pontjának két táblázata, ezzel a kéréssel: írd le
  lapról lapra, melyik szám hol van és merre áll a talpa, aztán vesd össze a referenciával. Enélkül a tükrözött számozás átcsúszik.
- **Kész nyomdai fájlnál** a feketére és a világosra tett képet is kapja meg, eredeti méretű kivágásokkal.
- Ahol a két ellenőrzés egyezik, az biztos hiba. A csak nála szereplő, magabiztos találatot is nézd meg
  újra, ne ízlésnek vedd.

## 4. Ellenőrzőlista és ítélet

Minden pontra: **megfelelt / nem felelt meg / nem ellenőrzött**, egy mondat bizonyítékkal (melyik kivágás).

| # | Pont | Forrás |
|---|---|---|
| L1 | Nincs védjegy, kiadói név, logó, kiadói lény vagy karakter, felismerhető kiadói megjelenés; a bakancson nincs három párhuzamos csík | lexikon 1., stílus-biblia 5. |
| L2 | Nincs okkult, vallási, politikai jel és valós írásrendszer-zagyvaság | lexikon 1. |
| L3 | A felirat betűje licencelt; szürke zónás elemre van jóváhagyás | lexikon 1. |
| R1 | A kockák formája és számai valósak, a d20 lapról lapra egyezik a referenciával (számok helye és állása), a kiemelt lap a poénhoz illik | lexikon 2., `d20-referencia.png` |
| R2 | A színkód helyes (életerő piros, mana kék, méreg zöld) | lexikon 3. |
| R3 | A szereplő a brief szerinti; a goblin csak indokolt esetben van a képen, akkor minden kötelező jegyével és kéretlen monokli nélkül | lexikon 4., `grafika` 9. |
| R4 | A tárgyak korhűek, nincs véletlen modern elem | lexikon 5. |
| R5 | A felirat és a kép összetartozik, a tárgyak nem mondanak ellent a feliratnak; a poén és a felirat nem ismétel meglévő darabot | lexikon 6. |
| T0 | A világos matricakontúr csak a teljes grafika külső szélén fut; a szereplők, tárgyak és betűk körül belül nincs | `grafika` 10. |
| T1 | A felirat betűre egyezik a briefével, nincs zagyva szöveg sehol a képen | brief |
| T2 | Kezek, arc, anatómia rendben; nincs torzult vagy összeolvadt részlet | brief |
| T3 | Nyomdai fájl: méret, 300 DPI, sRGB-profil, nincs félátlátszó képpont, üres szél (géppel: `python scripts/grafika/grafika.py ellenoriz ki.png`); nincs a rajzon belül maradt szürke háttérfolt vagy krém folt (szemmel) | stílus-biblia 4. |
| T4 | A felirat a házi betűvel szedett, egy betű sincs kitakarva; a poén helye világos és elég nagy | stílus-biblia 4., 6. |

- Ide csak olyan kép kerül, amely az `otlet-es-kritika.md` K1-K7 pontjain átment; a hibátlanság önmagában nem elég.
- Egy **L** pont bukása a képet kizárja, javítás vagy jóváhagyás nélkül nem mehet tovább.
- A megmaradt hibát és a „nem ellenőrzött” pontokat kimondjuk, amikor a képet megmutatjuk.

## 5. Javítás

- A legkisebb hibás elemet javítsd: kivágás, szín, felirat cseréje utómunkában, vagy célzott újragenerálás.
  Egy már elfogadott képet ne generálj újra egy apró hiba miatt.
- **A review után képenként legfeljebb egy újragenerálás.** Az összes hibát gyűjtsd össze, és egyetlen promptban
  javíttasd, a legolcsóbb megfelelő szerkesztőmodellel. Ami utána is hibás, azt kézi utómunkával, token nélkül javítsd,
  vagy a hibát megnevezve vidd a felhasználó elé: ő dönt az elfogadásról, az elvetésről vagy egy újabb generálásról.
- A review a hibákat eszerint sorolja be: újragenerálást igényel, kézzel javítható, vagy elfogadható.
- A tokenkeretet (Kittl) ne lépd túl.

## 6. A kör jegyzete

Minden kör saját almappát kap a Drive napi beérkezőjében (`1-beerkezo/<dátum>/<kör-neve>/`), benne a képekkel és egyetlen `kor.json`
fájllal. A következő session ebből tudja, mi készült és mi a döntés. A napi beérkező a munkaterület; a jóváhagyott, termékbe kerülő
fájlok a kollekció mappájába kerülnek (`docs/brand/pod-pipeline-overview.md` 4.). Fájlnév: `<dizájn-nev>.png`, a fekete ruhás
változat `<dizájn-nev>-fekete-ruhara.png`, javítás új fájlként `-v2`. Darabonként ennyi kell:

```json
{
  "kor": "2026-12-27-dtg-proba",
  "keszitette": "név és eszköz",
  "tokenek": 340,
  "darabok": [
    {
      "fajl": "team-building.png",
      "felirat": "TEAM BUILDING",
      "poen": "A nekromanta kezében a csontváz hiányzó lábszára.",
      "kittl": [{ "id": "...", "modell": "...", "prompt": "..." }],
      "utomunka": ["felirat szedve", "háttér levéve", "DTG-fájl"],
      "ellenorzes": { "K": "marad", "L": "megfelelt, védjegykeresés nyitott", "R": "megfelelt", "T": "megfelelt, próbanyomat nyitott" },
      "marado_hiba": [],
      "dontes": { "ki": "", "mikor": "", "mi": "" }
    }
  ]
}
```

- Az eldobott ötletet és vázlatot is írd bele egy sorban, az okkal együtt, hogy ne jöjjön elő újra.
- A `ready-for-print/manifest.json` csak a jóváhagyott, termékbe kerülő darabokat tartalmazza.
- Másik kör jegyzetét ne írd át. Ha közös fájlt kell módosítani, előbb olvasd vissza, és csak hozzáfűzz.
