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

## 4. Google Drive biztonsági mentés (API v3 / `POD_BACKUP_DIR`, ADR-0019)

Mivel a `.gitignore` kizárja az `assets/*.png`, `ready-for-print/*.png` és `ready-for-print/*.svg` fájlokat a repóból, a jóváhagyott nyersanyagok és a 300 DPI-s nyomdakész fájlok megőrzéséhez a `scripts/backup-pod-assets.ts` közvetlenül a Google Drive REST API v3-on keresztül (vagy opcionálisan lokális Google Drive Desktop szinkronmappába a `POD_BACKUP_DIR` változóval) menti a fájlokat:

```text
<GOOGLE_DRIVE_FOLDER_ID (vagy POD_BACKUP_DIR)>/
└── <brand>/                       # pl. kincsgoblin
    └── <collection>/              # pl. core-season-1-drop
        ├── raw/                   # assets/ tartalma (master-reference.png, nyers koncepciók)
        ├── ready-for-print/       # manifest.json-ban hivatkozott 300 DPI PNG/SVG fájlok
        ├── archive/               # --archive flaggel áthelyezett, már eltávolított tervek
        └── manifest.json          # aktuális manifest pillanatkép
```

- **Környezeti változók (`.env.local`):**
  - `GOOGLE_DRIVE_FOLDER_ID` (teljes Drive mappa URL vagy ID, pl. `1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T`)
  - Hitelesítés: OAuth2 (`GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`) **vagy** Service Account (`GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY_FILE` / `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON`)
  - Opcionális lokális mód (`GOOGLE_DRIVE_FOLDER_ID` nélkül): `POD_BACKUP_DIR`
- **Futtatás:** `node --experimental-strip-types scripts/backup-pod-assets.ts`
- **Védelem és archiválás:** alapértelmezettként nem írja felül a már meglévő eltérő fájlokat (`--overwrite` kell a frissítéshez), és nem töröl semmit; a `manifest.json`-ból kikerült fájlokat az `--archive` (vagy `--prune`) flag helyezi át az `archive/<timestamp>/` mappába.

### Új fejlesztő bekötése (Google Drive OAuth2)

Előfeltétel: a cél Drive mappa (`1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T`) meg legyen osztva **Szerkesztő (Editor)** joggal a fejlesztő Google-fiókjával, a projekt tulajdonosa pedig biztonságos privát csatornán küldje át a `GOOGLE_DRIVE_CLIENT_ID` és `GOOGLE_DRIVE_CLIENT_SECRET` értékeket (ha az OAuth app *Testing* módban van, a fiókot fel kell venni a *Test users* listára is; tartós tokenhez *In production* mód szükséges).

1. **Friss `demo` ág lehúzása:** `git checkout demo && git pull origin demo`
2. **Saját Refresh Token generálása** (`https://developers.google.com/oauthplayground`):
   - Jobb felül **fogaskerék** → pipáld be a **Use your own OAuth credentials** opciót → írd be a kapott **OAuth Client ID**-t és **OAuth Client secret**-et → **Close**.
   - Bal oldalon scope: `https://www.googleapis.com/auth/drive` → **Authorize APIs**.
   - Lépj be a saját Google-fiókoddal → a figyelmeztetésnél kattints: **Advanced → Go to KincsGoblin (unsafe) → Continue**.
   - A 2. lépésben nyomj az **Exchange authorization code for tokens** gombra → másold ki a **Refresh token**-t.
3. **`.env.local` létrehozása a repó gyökerében** (gitbe soha nem kerül):
   ```env
   GOOGLE_DRIVE_FOLDER_ID=1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T
   GOOGLE_DRIVE_CLIENT_ID=<privátban kapott érték>
   GOOGLE_DRIVE_CLIENT_SECRET=<privátban kapott érték>
   GOOGLE_DRIVE_REFRESH_TOKEN=<a most generált Refresh token>
   ```
4. **Próba:** `node --experimental-strip-types scripts/backup-pod-assets.ts --dry-run` (hibátlan futásnál `exit 0` és a Drive-on már meglévő fájlok száma látszik `Unchanged` alatt).

## 5. Kapcsolódó fájlok a repóban

- [SKILL.md](file:///C:/Kódolás/KincsGoblin/.agents/skills/grafika/SKILL.md) és [grafika.md](file:///C:/Kódolás/KincsGoblin/.agents/workflows/grafika.md) — az automatizált 5 fázisú workflow
- [style-bible.md](file:///C:/Kódolás/KincsGoblin/docs/brand/style-bible.md) — színek, stílus-kulcsszavak és karakter-biblia
- `assets/master-reference.png` — végleges karakter referencia (`3072×4096 px`, lokális fájl, `.gitignore` kizárja a gitből)
- [manifest.json](file:///C:/Kódolás/KincsGoblin/ready-for-print/manifest.json) — 300 DPI fájlok, Printify `product_id`-k és mockup URL-ek
- [backup-pod-assets.ts](file:///C:/Kódolás/KincsGoblin/scripts/backup-pod-assets.ts) — Google Drive (`POD_BACKUP_DIR`) biztonsági mentő szkript
- [upload-to-printify.ts](file:///C:/Kódolás/KincsGoblin/scripts/upload-to-printify.ts) — Printify REST API feltöltő szkript
