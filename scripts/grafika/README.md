# Nyomdai grafika szkriptjei

A `grafika` skill használja őket (ADR-0023). Fejlesztői gépen futnak, a build és a CI nem függ tőlük.

```bash
pip install -r scripts/grafika/requirements.txt   # Python 3.12+
```

## Nyomdai fájl

Bemenet: felskálázott kép felirat nélkül, egyszínű világosszürke háttéren, a képgenerátor által rajzolt krém külső kontúrral. A
szkript ebből a kontúrból ismeri fel a figurák közti réseket; nélküle a rés szürkén benne marad, és ezt az ellenőrzés nem látja. Kimenet: `4500 × 5100 px`, 300 DPI, átlátszó PNG, és
mellette a `-fekete-ruhara` változat, amelyből a fekete ki van hagyva.

```bash
python scripts/grafika/grafika.py nyomda kep.png ki.png --sor "WE HAD TO;krem;0.72" --sor "BE SURE;krem;0.86" --ratet 0.006
```

- `--sor "SZOVEG;szin;szelesseg;kozep;teteje"`: soronként egy. Szín: `krem`, `arany`, `voros`. A szélesség és a közép a rajz
  szélességéhez, a sor teteje a rajz magasságához mérve; az utolsó kettő elhagyható, ilyenkor a sor középre, az előző alá kerül.
- `--ratet`: ennyivel ér a rajz a felirat fölé, a magasság arányában.
- `--sor` nélkül felirat nélküli darab készül.

A parancs a végén ellenőriz: méret, DPI, színprofil, félátlátszó képpont, üres szél, leszakadt folt, kitakart betű. Hiba esetén a
kilépési kód 1. A rajz minőségét, a kezet, az arcot, a poént és a rajzon belül maradt háttérfoltot nem
méri, azt szemmel kell nézni. A betűben nincs Ő és Ű; ilyen feliratnál a szkript megáll.

```bash
python scripts/grafika/grafika.py ellenoriz ki.png          # csak ellenőrzés
python scripts/grafika/grafika.py lap lap.png 1.png 2.png   # áttekintő fekete alapon, kicsiben és szürkében is
```

## D20

```bash
python scripts/grafika/d20.py kocka.png --lap 20            # vagy --lap 1; --szin 150,24,40
python scripts/grafika/d20.py --referencia .agents/skills/grafika/references/d20-referencia.png
python scripts/grafika/d20.py --teszt
```

A számozás minden rajz előtt önteszten megy át: szomszédok, körüljárás, szemközti lapok összege 21, nincs tükrözött lap.

## Betű

`font/Caprasimo-Regular.ttf`, SIL Open Font License 1.1 (`font/OFL.txt`).
