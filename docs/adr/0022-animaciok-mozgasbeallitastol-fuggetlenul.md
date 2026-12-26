# ADR-0022: Az animációk a rendszer mozgásbeállításától függetlenül futnak

- Állapot: elfogadott
- Dátum: 2026-12-05
- Döntéshozók: SMark2256
- Jóváhagyás: SMark2256, 2026-12-05, opciós kérdésre adott válasz a Tekercs-redesign agent-sessionjében: „ne
  lehessen kikapcsolni az animációkat”
- Ticket: nincs (Redesign 2.0, `redesign-scroll` ág; a demóra vitel előtti ticketben rögzítendő)

## Kontextus

- Az ADR-0004 szerint minden animáció tiszteletben tartja a `prefers-reduced-motion` beállítást
  (`MotionConfig reducedMotion="user"`), és a Redesign 2.0 terve (`docs/brand/redesign-scroll-terv.md`, D8, D10)
  is így készült: csökkentett mozgásnál minden díszítő mozgás leállt.
- A beállítás sok gépen nem tudatos választás: Windows „Animációs effektusok” kapcsolója, távoli asztal,
  virtuális gép vagy „legjobb teljesítmény” profil is bekapcsolja. Ilyenkor a Tekercs-téma lebegő tárgyai,
  szikrái, rúnaköre és belépő animációi nem látszanak, és az oldal a koncepció lényegét veszíti el.
- A Tekercs-téma mozgásai díszítő jellegűek és folyamatosak (lebegés, szikrák, forgó rúnakör, körbefutó fény a
  legendás kártyán), így a WCAG 2.2.2 (Pause, Stop, Hide, A szint) a leállíthatóságot várná el.

## Döntés

1. Az animációk minden látogatónál futnak, a `prefers-reduced-motion` beállítástól függetlenül:
   - `MotionConfig reducedMotion="never"` (`shared/ui/motion/motion-provider.tsx`);
   - a CSS-ben nincs `prefers-reduced-motion` blokk és `motion-reduce:` változat;
   - a kliens-komponensek (lebegő tárgyak, szikrák, fejléc-elbújás) nem vizsgálják a beállítást;
   - a lebegő tárgyak SVG-iben nincs belső csökkentett-mozgás szabály.
2. Az oldalon sincs kapcsoló az animációk leállítására.
3. Ami megmarad, az nem hozzáférhetőségi, hanem teljesítmény- és helyzetfüggő korlát: a szikrák canvasa 700px
   alatt nem rajzol, rejtett lapon szünetel; mobilon kevesebb lebegő tárgy van; a billenés és a kurzor elől
   kitérés csak egérrel működik.

## Következmények

- A csökkentett mozgást kérő látogató (pl. vestibularis zavarral élő) is látja a folyamatos mozgást; ez
  rosszullétet okozhat, és az oldal nem felel meg a WCAG 2.2.2-nek és a 2.3.3-nak. Az EU akadálymentességi
  irányelve (EAA, Magyarországon 2025 óta alkalmazandó) a webshopokra is vonatkozik, a mikrovállalkozások
  kivételével. Ha a cég kinövi a kivételt, vagy panasz érkezik, a döntést felül kell vizsgálni (javasolt: oldali
  szüneteltető kapcsoló).
- Új animációnál nem kell `prefers-reduced-motion` ágat írni; a teljesítményszabály (csak `transform`,
  `opacity`, `clip-path`, `stroke-dashoffset`) változatlan.
- Az e2e smoke-teszt `reducedMotion: "reduce"` mellett azt ellenőrzi, hogy az animációk futnak.
- Frissítve: ADR-0004 (állapot), `kg-stack` (Animáció sor), `kg-brand-design`, `docs/brand/redesign-scroll-terv.md`.

## Mérlegelt alternatívák

| Alternatíva | Miért nem |
| ----------- | --------- |
| Marad a `prefers-reduced-motion` tisztelete (ADR-0004) | Sok gépen nem tudatos beállítás, és a Tekercs-téma élménye eltűnik |
| Mindenkinél animál, de az oldalon van szüneteltető kapcsoló | A WCAG 2.2.2-nek megfelelne, de a döntéshozó nem kért kikapcsolási lehetőséget |
| Csökkentett mozgásnál csak a nagy mozgás (parallax, zoom, billenés) marad el | Részleges megoldás; a döntéshozó a teljes élményt kérte mindenkinek |
