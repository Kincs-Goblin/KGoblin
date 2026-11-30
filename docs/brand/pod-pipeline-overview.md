# KincsGoblin POD Grafikai & Printify Pipeline — Összefoglaló

Ez a dokumentum a **Core + Season 1 Drop** teljes tervezési, nyomdai előkészítési és Printify REST API feltöltési folyamatát foglalja össze.

## 1. Folyamatábra (5 fázis)

```mermaid
flowchart LR
    P1["1. FÁZIS: Style Fixing<br/>docs/brand/style-bible.md"] --> P2["2. FÁZIS: Master Reference<br/>assets/master-reference.png"]
    P2 --> P3["3. FÁZIS: Lineup Sheet<br/>7 koncepcióból 3 jóváhagyva"]
    P3 --> P4["4. FÁZIS: Nyomdai véglegesítés<br/>300 DPI PNG + Mockupok"]
    P4 --> P5["5. FÁZIS: Printify REST API<br/>6 termék (Shop #29967042)"]
```

## 2. Vizuális & nyomdatechnikai döntések

- **Stílus:** Semi-stylized dark fantasy comic streetwear, kézzel rajzolt tusvonalak változó vonalvastagsággal, kemény élű kétlépcsős cel-shading.
- **DTG / DTF szabály:** 100% tömör (`opaque`) kitöltés, nincs félátlátszó füst, glow vagy gradiens; sötét textilen törtfehér külső sticker-kontúr választja le a grafikát.
- **sRGB színpaletta:** Smaragd/zsályazöld (`#1F6E4A`), Antik arany (`#D4A024`), Elektromos mana-kék (`#1E90FF`), Rubinvörös (`#B81D3A`), Mély antracit/tusfekete (`#141619`).
- **Kittl workspace:** `Mark's Team` (`enhanced` háttéreltávolítás + `upscale`).

## 3. Termék- és üzleti modell (OPT OnDemand CZ)

| Termék | Blueprint | Nyomda | Pozíció | Színek & Méretek |
|---|---|---|---|---|
| Póló | Gildan 5000 (`6`) | OPT OnDemand CZ (`30`) | `front` (`4200×4800`) | `Black`, `Dark Heather`, `Natural` (`S–2XL`) |
| Pulóver | Gildan SF500 (`1525`) | OPT OnDemand CZ (`30`) | `back` (`3461×3955`, `y: 0.54`) | `Black`, `Charcoal`, `White` (`S–2XL`) |

- **Miért hátnyomat a hoodie-n?** Az SF500 eleje a kenguruzseb miatt csak `3461×2306 px` (fekvő), a hátulja viszont `3461×3955 px` (+72% magasság), így egypozíciós áron teljes méretben érvényesül a grafika.
- **Létrehozott Printify termékek (`Shop #29967042`):**
  - **Out of Mana (Healer AFK):** Tee `6b0df28a2f74cb416d0e797f` · Hoodie `6b0df5989146a521ce09cb6c`
  - **Loot Goblin Mode:** Tee `6b0df29125fae169a1098187` · Hoodie `6b0df59a5271e393210df3ba`
  - **Trust Issues (Mimic Chest):** Tee `6b0df298d3674341e90e2979` · Hoodie `6b0df59b3c05d28866051b9d`

## 4. Kapcsolódó fájlok a repóban

- [SKILL.md](file:///C:/Kódolás/KincsGoblin/.agents/skills/grafika/SKILL.md) és [grafika.md](file:///C:/Kódolás/KincsGoblin/.agents/workflows/grafika.md) — az automatizált 5 fázisú workflow
- [style-bible.md](file:///C:/Kódolás/KincsGoblin/docs/brand/style-bible.md) — színek, stílus-kulcsszavak és karakter-biblia
- [master-reference.png](file:///C:/Kódolás/KincsGoblin/assets/master-reference.png) — végleges karakter referencia (`3072×4096 px`)
- [manifest.json](file:///C:/Kódolás/KincsGoblin/ready-for-print/manifest.json) — 300 DPI fájlok, Printify `product_id`-k és mockup URL-ek
- [upload-to-printify.ts](file:///C:/Kódolás/KincsGoblin/scripts/upload-to-printify.ts) — Printify REST API feltöltő szkript
