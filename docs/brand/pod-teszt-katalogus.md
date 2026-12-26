# POD teszt-katalógus (gamer brand)

A gamer brand tesztadatai a saját grafikáinkból készülő Print-on-Demand termékek: póló, kapucnis pulóver és
matrica. Ez váltja a korábbi gamer-periféria tesztadatot a fixture-ben (előnézeti Worker, e2e) és a helyi Woo
seedjében is. Állapot: 2026-12-06, a `redesign-scroll` előnézeten.

## Rögzített döntések

| Téma | Döntés | Indoklás |
|---|---|---|
| Hatókör | Fixture és seed is, a perifériák helyett | Az előnézet és a helyi Woo ugyanazt mutassa |
| Kollekció | A kollekció maga a Woo-kategória; a termék típusa szűrhető `Típus` attribútum | Saját kollekcióoldal kódváltozás nélkül |
| Képek | A repóban, WebP-ben (`apps/web/public/brands/gamer/products/`) | Nincs külső CDN-függés (ADR-0020 szellemében) |
| Grafikák | Mind a 8 kész grafika (a 3 Printify-os és az 5 csak Kittl-es) | A felhasználó választása |
| Egy forrás | `wordpress/seed/pod-catalog.json` írja le a katalógust; ebből dolgozik a seed és a fixture-generátor | A kettő nem csúszhat el |

## Folyamat

```mermaid
flowchart LR
    A["wordpress/seed/pod-catalog.json"] --> B["pnpm --filter @kg/woo-client fixtures:generate"]
    B --> C["test/fixtures/*.json"]
    C --> D["Fixture-kliens (előnézet, e2e)"]
    A --> E["seed-brand.php (helyi Woo)"]
    F["apps/web/public/brands/gamer/products/*.webp"] --> D
    F --> E
```

- A fixture a Woo-s képcímet (`http://localhost:8080/wp-content/uploads/kg-seed/pod/<fájl>`) tárolja, ahogy a seed
  is feltölti. A fixture-kliens `mediaBaseUrl` mellett ezt a webes útvonalra (`/brands/gamer/products/`) írja át,
  így az előnézeti Workeren is látszanak a képek.
- A seed a képeket a Docker Compose-ban csak olvashatóan csatolt `/var/www/seed-media` mappából tölti fel.

## Katalógus

Három kollekció (kategória), nyolc grafika, grafikánként póló, pulóver és matrica, plusz kollekciónként egy
egyszerű (nem variábilis) matricacsomag: 27 termék.

| Kollekció | Grafikák |
|---|---|
| Goblin-tanya | Loot Goblin (legendás), Over Encumbered (ritka), Out of Mana (epikus) |
| Mimik-kincstár | Trust Issues (epikus), Pay to Win (ritka) |
| Respawn-pont | No Autosave (ritka), Skill Issue (gyakori), Recharging Mana (gyakori) |

| Típus | Változatok | Ár | Szállítás |
|---|---|---|---|
| Póló | Szín (Fekete, Szénszürke, Törtfehér) × Méret (S-2XL) | 12 990 Ft | 5-8 munkanap |
| Kapucnis pulóver | Szín (Fekete, Szénszürke, Fehér) × Méret (S-2XL), hátoldali nyomat | 22 990 Ft | 5-8 munkanap |
| Matrica | Méret (7,5 / 10 / 15 cm) | 1 490 / 1 990 / 2 990 Ft | 3-5 munkanap |
| Matricacsomag | egyszerű termék | 2 990-4 490 Ft | 3-5 munkanap |

A ritkaság a grafikáé, minden típusa örökli; a csomagok ritkák.

### Tesztállapotok

| Termék | Állapot | Mit fed le |
|---|---|---|
| Out of Mana póló | akciós (10 990 Ft), Omnibus 11 990 Ft | akciós ár, 30 napos legalacsonyabb ár |
| Loot Goblin póló | Törtfehér 2XL nem létezik | nem elérhető kombináció |
| Trust Issues póló | Törtfehér 2XL elfogyott; régi slug: `trust-issues-mimic-polo` | elfogyott változat, 301 átirányítás |
| Trust Issues pulóver | Fekete XL: még 2 db | kevés készlet |
| Pay to Win pulóver | előrendelhető, 10-14 munkanap | előrendelés |
| No Autosave matrica | teljesen elfogyott, szándékosan kép nélkül | elfogyott termék, képhelyettesítő |
| Skill Issue matrica | a 15 cm akciós | változatonkénti akció |
| Goblin-tanya matricacsomag | akciós egyszerű termék | kártyáról kosárba, akciós szűrő |
| Respawn-pont matricacsomag | még 3 db | kevés készlet egyszerű terméken |

## Képek

- Pólók és pulóverek: a Printify-mockupokból (3 pólószín, 3 pulóverszín) helyben kitöröltük a mintát, és erre a
  sablonra került mind a 8 grafika (NumPy + Pillow). A ruha színe így a Printify-mockup színe. Fájlnév:
  `<grafika>-<polo|pulover>-<szín>.webp`.
- Matricák: a kivágott grafika fehér die-cut szegéllyel és árnyékkal (`<grafika>-matrica.webp`); csomagok:
  `<kollekció>-matricacsomag.webp`.
- Minden termékkép fehér hátterű, 900 × 900 px, WebP. Árnyék csak a matricán van (a die-cut matrica kis vetett
  árnyéka), a ruhán nincs. A kép keverési mód nélkül kerül a lapra: a `multiply` a pergamen színével torzítaná a
  ruha színét (a fehér ruha átlátszónak hatna).
- Forrás: a Kittl-feltöltések (Mark's Team) és a `ready-for-print/manifest.json` Printify-mockupjai. A képek
  tesztadatok; a végleges termékképek a Printify-ból és a Woo médiatárából jönnek.

## Tudatosan kimarad

- Printify-termékek létrehozása a további 5 grafikához (külső írás, külön kérésre).
- Valódi Woo-szinkron a Printify-ból (POD-adapter, külön ticket).
- A régi gamer-periféria képek és termékek: a seed a régi SKU-kat kukába teszi, a régi kategóriákat törli.
