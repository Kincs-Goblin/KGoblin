# Ötlet, vázlat, kritika

A `kep-ellenorzes.md` azt nézi, hibás-e a kép. Ez a fájl azt, hogy **jó-e**: van-e poénja, elsőre olvasható-e, felvenné-e
valaki. Előbb jön, mint a hibakeresés: gyenge ötletet nem javítunk, hanem eldobunk.

## 1. Ötlet (kép és token nélkül)

1. **Tiltólista:** írd le a téma 5-10 legkézenfekvőbb ötletét. Ezek kiesnek, hacsak nincs rajtuk egy valódi csavar.
2. **Mennyiség:** legalább 20 egysoros ötlet, értékelés nélkül. Legalább négy úton keress:
   - ütköztetés: a fantasy világ egy hétköznapi formával (nyugta, céges levél, panaszkönyv);
   - fordított nézőpont: a szörny, a láda, a boltos vagy a kard szemével;
   - ráközelítés: egyetlen tárgy vagy mozdulat az egész helyett;
   - túlzás: ugyanaz tízszeresen, rezzenéstelen arccal;
   - megszorítás: szöveg nélkül, egy szereplővel, két színnel.
3. **Poénpróba:** írd le egy mondatban: „Azt hinnéd, hogy ..., de ...”. Ha nem megy, az téma, nem poén.
   - A rajz és a felirat **ne ugyanazt mondja**: a kettő közti ellentmondásból jön a nevetés. Ha a felirat elmagyarázza a
     képet, a felirat megy ki.
   - A csattanó a végén van, utána semmi. A feliratból minden fölösleges szó kiesik.
   - Konkrét legyen: egy felismerhető játékoshelyzet, ne „vicces fantasy jelenet”.
   - A csattanóhoz legalább 10 változat készüljön; az első három szinte mindig a közhely.
4. **Viselési próba:** ki venné fel, és mit mond vele magáról? Ha a válasz csak annyi, hogy „aki szereti a fantasyt”, kiesik.
5. Minden ötlet pontot kap 1-5-ig: poén, frissesség, egyetlen erős kép, viselhetőség. **Bármelyik 3 alatt: kiesik.**

## 2. Vázlat

- Egy ötlethez **három vázlat** készül az olcsó modellel, szöveg nélkül. A három a jelenet megoldásában térjen el (kivágás, nézőpont,
  pillanat, felirat helye), ne a színekben: három színváltozat egy ötletnek számít.
- A vázlatokat együtt, egy lapon nézd: teljes méret, kicsiben és szürkeárnyalatban, fekete alapon
  (`python scripts/grafika/grafika.py lap lap.png 1.png 2.png 3.png`).
- **A kritika (4. pont) itt fut le, nem a kész képen.** Vázlatot eldobni olcsó, kész képet javítgatni drága.
- A felhasználó választ. **A nyertes készül el a drága modellel, a többi megy.** Ha egyik sem jó, az ötlet esik ki, nem
  negyedik vázlat jön.

## 3. Kompozíció (promptba is)

- **Egy ötlet, egy fókuszpont.** Legfeljebb 3-5 elem; amelyiknek nincs dolga a poénban, az nincs a képen.
- **Sziluett:** feketére töltve is érthető, ki mit csinál. A kéz, a fegyver és az arc ne a test előtt vesszen el.
- **Lendület:** a póznak legyen íve (C vagy S), a legsűrűbb pillanatban elkapva. Ne szemből, középen, mereven álljon.
- **Arc:** egy pontos érzelem, nem általános vigyor. A szemhéj és a szemöldök játsszon, a két fél ne tükörkép.
- **Méretkülönbség:** egy nagy, egy közepes, egy kicsi forma. Az egyforma méretű elemek unalmasak.
- **Részlet csak a fókuszban;** a ruha, a kő és a háttér egyszerű nagy folt.
- **Háttér:** alapesetben nincs. Teljes jelenet csak akkor, ha a poén nélküle nem érthető.
- **Szín:** a paletta 2-3 színe uralkodik, egy hangsúly a poén helyén.
- **Felirat:** legfeljebb 5 szó. A felül íves, alul széles kétsoros felirat nem alapbeállítás: lehet a képen belüli tárgyon,
  egy sorban, vagy sehol. Betű, méret, szín: `style-bible.md` 6.
- **Változatosság a kollekcióban:** 8 darabból legalább 2 felirat nélküli, legalább 2 csak tárgy, és ugyanaz a szereplőtípus vagy
  elrendezés legfeljebb háromszor szerepel. Ugyanaz a poén vagy felirat nem lehet két darabon.

## 4. Kritika és döntés

Friss szemű ellenőr kapja, a brief és a poén magyarázata nélkül. Előbb mondja el, mit lát és mi a vicc, csak utána kapja meg a
listát.

| # | Pont | Megbukik, ha |
|---|---|---|
| K1 | A poén magától érthető | az ellenőr nem vagy mást értett |
| K2 | Van benne csavar | a felirat csak leírja a képet, vagy a poén bármelyik fantasy pólón rajta lehetne |
| K3 | Távolról is működik | 150 px széles, szürkeárnyalatos képen nem derül ki, mi történik, vagy a poén a legkisebb, legsötétebb rész |
| K4 | Egy fókuszpont van | a szem két vagy több hely között ugrál |
| K5 | A póz és az arc él | merev, szembenéző, semmilyen arckifejezés |
| K6 | Viselhető | gyerekes, zsúfolt, vagy csak képernyőn mutat |
| K7 | Nem általános AI-kép | egyenletes részletesség mindenhol, középre tett szimmetria, dísznek odaszórt tárgyak |

- **Marad:** mind a hét rendben. Jöhet a hibakeresés a `kep-ellenorzes.md` szerint.
- **Újratervezés:** K1, K2 és K6 rendben, a kivitelezés gyenge. Új vázlatkör, nem foltozás.
- **Kuka:** K1, K2 vagy K6 megbukott.
- Az ízlésbeli megjegyzést jelöld „ízlés”-nek; az nem buktat.
- Az ítélet legyen szigorú: ha bizonytalan vagy, nem „marad”. A felhasználó döntését (tetszik, nem tetszik, miért) írd a
  kollekció jegyzetébe, és a következő körben ehhez mérj.

## Források

A módszer innen származik, a KincsGoblin pólóira átírva: `novincode/creator-skills` (`creative-ideation`, `comedy-writing`,
`illustration`, `art-direction`; MIT) és `hermes-hq/hodios-dist` `critique-graphic-design` (CC0-1.0), GitHub, 2026-12-27.
