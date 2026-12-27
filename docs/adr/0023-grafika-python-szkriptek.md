# ADR-0023: Nyomdai grafika előkészítése Python-szkriptekkel

- Állapot: elfogadott
- Dátum: 2026-12-27
- Döntéshozók: SMark2256
- Jóváhagyás: SMark2256 válasza a T3 Code szálban (2026-12-27) arra a kérdésre, hogy bekerülhetnek-e a Python-szkriptek a repóba új eszközként, külön PR-ban és ADR-rel: „javítani kéne akkor ezeket és mehetnek proba után mehet majd demo branchre”
- Ticket: nincs

## Kontextus

A pólógrafikák nyomdai előkészítését (háttér levétele, felirat, 300 DPI-s átlátszó PNG, d20 számozása) eddig minden
munkamenetben eldobható szkriptek végezték. Emiatt ugyanazok a hibák tértek vissza: krém folt a rajzon belül, félátlátszó
szél, tükrözött kockaszám, a képgenerátor által rajzolt, ezért nem igazolható licencű felirat.

A repó Node/pnpm alapú, képfeldolgozó eszköz nincs benne. A `sharp` (Node) tud méretezni és rétegezni, de összefüggő
területet keresni és távolságtérképet számolni nem, márpedig a kivágás és a kontúr ezekre épül.

## Döntés

- Két szkript kerül a `scripts/grafika/` mappába: `grafika.py` (nyomdai fájl, gépi ellenőrzés, áttekintő lap) és `d20.py`
  (szabályos d20 rajza, önteszttel, és a skill referenciaképe).
- Python 3.12 vagy újabb, a rögzített függőségek a `scripts/grafika/requirements.txt`-ben: Pillow, NumPy, OpenCV (headless).
- A házi betű, a Caprasimo (SIL Open Font License 1.1) a licencével együtt a `scripts/grafika/font/` mappában van.
- Fejlesztői gépen, kézzel futnak. Az alkalmazás, a build és a CI nem függ tőlük.

## Következmények

- Könnyebb: minden kép ugyanazon az úton lesz nyomdai fájl, a méret, a DPI, a színprofil, az átlátszóság és a kitakart betű
  géppel ellenőrzött.
- Nehezebb: aki grafikát készít, annak Python kell, és a szkriptet karban kell tartani. A CI nem futtatja őket.
- Frissült: `kg-stack` döntésnapló, `AGENTS.md`, `grafika` skill és referenciái.
- A Caprasimóban nincs Ő és Ű, ezért magyar felirathoz korlátozottan használható; a szkript ilyenkor megáll.
- A vonalvastagság, a színek világosítása és a fekete kihagyása próbanyomat után pontosítandó.

## Mérlegelt alternatívák

| Alternatíva | Miért nem |
| --- | --- |
| Marad az eldobható szkript | Minden körben újraíródik, és ugyanazok a hibák jönnek vissza |
| Node + `sharp` | A kivágáshoz és a kontúrhoz szükséges képelemzést kézzel kellene megírni |
| Kittl a felirathoz és a kivágáshoz | A felirat ott kézi munka marad, a kivágás beleharapott a krém kontúrba, és a kimenet nem ellenőrizhető géppel |
