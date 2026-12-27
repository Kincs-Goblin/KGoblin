---
name: grafika
description: Póló- és pulóvergrafika tervezése a KincsGoblinnak ötlettől a DTG-nyomtatásra kész, átlátszó hátterű PNG-ig, Kittl MCP-vel - ötletszűrés, három vázlat, választás, kritika, képellenőrzés, valódi betűvel szedett felirat, nyomdai fájl, mentés a közös Drive-ra. Licenc- és IP-szabályok, RPG vizuális lexikon. Használd, ha új póló- vagy pulóvergrafikát, ötletet, vázlatot vagy variációt kérnek, meglévő grafikát kell javítani, megítélni vagy nyomdára előkészíteni, vagy a Printify-feltöltés a feladat. Triggerek - „csinálj pólót”, „új grafika”, „ötletek pólóra”, „nyomdakész”, „DTG”, „nézd át a grafikát”, „töltsd fel Printify-ra”.
---

# Grafika

A végeredmény a **kész grafika**: DTG-re előkészített, átlátszó hátterű PNG. A ruhára helyezést és a mockupot a csapat
végzi; azt és a Printify-feltöltést csak külön kérésre csináld.

## Mikor mit olvass

| Mikor | Fájl |
|---|---|
| Indulásnál, minden prompt előtt | `docs/brand/style-bible.md`: stílus, paletta, betű, DTG-értékek, méretek |
| Ötletnél, vázlatnál, kritikánál | `references/otlet-es-kritika.md` |
| Briefnél és ellenőrzésnél, ha RPG-elem vagy licenckérdés van | `references/rpg-lexikon.md`; kockánál a `references/d20-referencia.png` is |
| Minden kész kép után, és a kör lezárásánál | `references/kep-ellenorzes.md` (a jegyzet formája is ott van) |
| Csak Printify-kérésnél | `references/printify.md` |

## Szabályok

1. **Kevés kérdés.** A stílus, a paletta és a kabalafigura kész: ezekre ne kérdezz rá újra. Egyszer kérdezz, ha a téma vagy a
   darabszám hiányzik. Kötelező megállni a vázlatok után, mert a választás a felhasználóé.
2. **Csak a grafika.** Alapesetben első oldali nyomat készül. Mellkas-embléma vagy hátnyomat csak kérésre.
3. **DTG az első vázlattól.** A `style-bible.md` 4. pontja szerinti vonal, folt, világosság és szín már a promptban benne van,
   nem utómunkában derül ki.
4. **Referencia csak goblinhoz.** Ha a goblin a képen van, a master reference-t kötelező átadni (hol van: `style-bible.md` 5.).
   Goblin nélküli képhez ne add be, mert átviszi az öltözéket és az arcot.
5. **Méret:** `style-bible.md` 4. pont, máshol ne adj meg számot. Kép nem kerül a gitbe (`git add -f` tilos), kivéve a
   `references/` kis referenciaképeit.
6. **Licenc és IP (minden más szabály előtt):**
   - Nem lehet a képen védjegy, kiadói vagy játéknév, logó, kiadó-specifikus lény vagy karakter, felismerhető kiadói
     megjelenés, licenc nélküli betű, valós okkult, vallási vagy politikai jel. Lista: `rpg-lexikon.md` 1. pont.
   - **Kétség esetén az elem nem kerül rá, és kérdezz.** Más játék, kiadvány vagy termék képét nem adjuk be referenciának, és
     nem promptolunk élő művész vagy stúdió stílusára.
7. **Hiteles fantasy.** A téma RPG, MMO, fantasy vagy kockás asztali játék. A kocka, bájital, lény, érme és tárgy a játékos
   szemével is hibátlan (`rpg-lexikon.md` 2-6.).
8. **Minden kész képet ellenőrizz** a `kep-ellenorzes.md` szerint. A megmaradt hibát nevezd meg, amikor megmutatod; licenchibás
   (L) kép nem mutatható jóváhagyásra. A review után képenként legfeljebb egy újragenerálás jöhet.
9. **A goblin nem kötelező szereplő:** a téma és a poén dönti el, ki van a képen.
   - Goblin csak akkor kerül rá, ha a poén róla szól (lop, kapzsi, gyűjtöget, alkudozik), vagy a brief kéri.
   - Próba: ha lovagra, varázslóra, szörnyre vagy tárgyra cserélve ugyanúgy működik a poén, ne goblin legyen.
   - Mellékalaknak vagy nézőnek sem kerül rá. A márkát a közös rajzstílus, a paletta, a betű és a humor adja.
10. **Világos matricakontúr csak kívül:** egyetlen krém vonal a teljes grafika külső szélén, belül sehol.
    - Az egymást fedő elemeket és a feliratot csak a fekete tuskontúr választja el.
    - A promptba: `one cream sticker outline around the outer silhouette of the whole artwork only, no inner outlines`.
11. **Előbb legyen jó, aztán hibátlan.** Minden új darab az `otlet-es-kritika.md` útján megy. **A gyenge ötletet eldobjuk, nem
    javítgatjuk**, és egy ötletre nem készül két külön darab.
12. **A feliratot nem a képgenerátor rajzolja.** A kép szöveg nélkül készül (a promptba: `no text`), a feliratot utána a házi
    betűvel szedjük (`style-bible.md` 6.). Így a betű licence igazolható, és nincs elírás.
13. **Saját kör, saját mappa.** Ketten dolgozunk ugyanazon a Drive-on és ugyanabból a Kittl-keretből. Minden kör új almappát kap
    saját jegyzettel; más körének fájlját nem írjuk át és nem töröljük.

## Folyamat

1. **Ötlet:** tiltólista, legalább 20 ötlet, pontozás. Mutasd meg a legjobb 3-5-öt egy-egy mondatban, a poénnal együtt. Ha a
   felhasználó már konkrét ötletet adott, ez a lépés kimarad, de a poénpróba nem.
2. **Vázlat:** ötletenként három, az olcsó modellel (kb. 20 token), szöveg nélkül.
3. **Kritika a vázlaton (K1-K7),** friss szemmel. Ami itt elbukik, ki sem kerül a felhasználó elé, vagy a hibát megnevezve kerül.
4. **Választás:** egy lapon, sorszámozva mutasd meg, a saját ajánlásoddal. **Várd meg a választ.**
5. **Végleges kép** csak a nyertesekből: a vázlat szerkesztésével, vagy ha a rajz gyenge, a drága modellel (kb. 50 token).
6. **Képellenőrzés** a `kep-ellenorzes.md` szerint, egyetlen javítókör.
7. **Felirat és nyomdai fájl:** felskálázás a Kittl standard módjával (ingyenes), utána a szkript leveszi a hátteret, megszedi a
   feliratot, egyetlen külső kontúrt rajzol, és ellenőriz. Példák: `scripts/grafika/README.md`.
   `python scripts/grafika/grafika.py nyomda kep.png ki.png --sor "WE HAD TO;krem;0.72" --sor "BE SURE;krem;0.86"`
8. **Nézd meg az eredményt** eredeti méretű kivágásokon is, fekete és világos alapon. A gépi „rendben” csak a mérhető pontokra szól.
   Ami kézi foltozást kérne, az visszamegy az 5. lépésbe. Kockára a `scripts/grafika/d20.py` rajza kerül.
9. **Átadás:** a kör mappájába kerül a kép és a jegyzet, a felhasználó kap egy áttekintő képet és a mappa linkjét. Mondd ki, mi
   nincs ellenőrizve (védjegykeresés, próbanyomat).

A tokenkeretet a kör elején nézd meg, és a végén írd le, mennyit használt a kör.

## Ha még nincs stílus vagy referencia

Új márkánál vagy új arculatnál előbb a stílus-biblia készül el: hangulat, 3-5 szín, ruhaszínek, betű. Utána három változat a
visszatérő szereplőre vagy tárgyra; a kiválasztott lesz a master reference. Mindkettő után meg kell várni a jóváhagyást.
