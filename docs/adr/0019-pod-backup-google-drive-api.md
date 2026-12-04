# ADR-0019: POD grafikai backup közvetlen Google Drive API v3-mal

- Állapot: elfogadott
- Dátum: 2026-12-04
- Döntéshozók: ricsmond12
- Jóváhagyás: ricsmond12 opciós kérdésre adott válasza a T3 Code szálban (2026-12-04): „Közvetlen Google Drive API v3 integráció a 1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T mappába (Service Account / OAuth, új ADR + kg-stack frissítés)”
- Ticket: KG-138

## Kontextus

A PR #40 (`60fbb3a`) kizárta a repóból az `assets/*.png`, `ready-for-print/*.png` és `ready-for-print/*.svg` fájlokat, hogy nagy binárisok ne terheljék a gitet. A [KG-138](https://kincsgoblin.atlassian.net/browse/KG-138) ticket eredetileg lokális Google Drive for Desktop szinkronmappára (`POD_BACKUP_DIR`) épült, azonban fejlesztői gépen Google Drive for Desktop kliens nélkül a webes Drive-mappa (`https://drive.google.com/drive/folders/1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T`) nem érhető el helyi fájlrendszerként.

A Google Drive REST API v3 integráció új külső szolgáltatási adatfolyamot vezet be, ami az `AGENTS.md` és a `kg-stack` skill szerint kötelező stack-döntést és ADR-t igényel.

## Döntés

A POD nyersanyagok (`assets/`), a 300 DPI-s nyomdakész fájlok (`ready-for-print/`) és a `manifest.json` pillanatkép mentése közvetlenül a **Google Drive REST API v3**-on keresztül történik a `scripts/backup-pod-assets.ts` szkriptből, új külső npm SDK (`googleapis`) hozzáadása nélkül, Node `fetch` + `node:crypto` használatával:

1. **Célmappa:** `GOOGLE_DRIVE_FOLDER_ID` környezeti változó (`.env.local`, alapértelmezett projekt-mappa: `1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T`), alatta `<brand>/<collection>/{raw/, ready-for-print/, archive/, manifest.json}` mappastruktúrával.
2. **Hitelesítés:** két támogatott mód (a lokális `.env.local`-ból, gitbe soha nem commitolva):
   - **OAuth2 Refresh Token** (`GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`) — személyes Google Drive („Saját meghajtó”) esetén is működik, a felhasználó saját tárhelykvótáját használja.
   - **Service Account** (`GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY_FILE` vagy `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON`) — Google Workspace Shared Drive vagy szerveroldali automatizálás esetén.
3. **Lokális mód megőrzése:** ha `POD_BACKUP_DIR` van beállítva (és nincs `GOOGLE_DRIVE_FOLDER_ID`), a lokális fájlrendszeri mentés továbbra is támogatott.
4. **Adatvédelem:** alapértelmezettként felülírás-védett (`--overwrite` kell a módosult fájlok frissítéséhez), és nem töröl (`--archive` / `--prune` az `archive/<timestamp>/ready-for-print/` mappába mozgatja a `manifest.json`-ból kikerült fájlokat).

## Következmények

- **Könnyebb:** Google Drive for Desktop telepítése nélkül, bármelyik fejlesztői gépről közvetlenül a közös Drive-mappába menthetők a POD grafikák.
- **Nehezebb:** egyszeri Google Cloud OAuth2 vagy Service Account kulcsbeállítás szükséges a `.env.local`-ban; hálózati hívást igényel a futtatás.
- **Frissített dokumentumok:** `kg-stack` skill döntésnapló, `AGENTS.md` („Stack röviden”), `.agents/skills/grafika/SKILL.md`, `docs/brand/pod-pipeline-overview.md`, `.env.example`.
- **Megvalósítás:** `KG-138` (`scripts/backup-pod-assets.ts`, `scripts/backup-pod-assets.test.ts`).

## Mérlegelt alternatívák

| Alternatíva | Miért nem |
| --- | --- |
| Csak Google Drive for Desktop (`POD_BACKUP_DIR`) | Kliensprogram telepítését és folyamatos szinkronizálását igényli minden fejlesztői gépen |
| `googleapis` npm csomag bevezetése | Feleslegesen nagy függőségi fa egyetlen karbantartási szkripthez; a Drive API v3 + OAuth2/JWT néhány tucat sorból megoldható Node `fetch` + `node:crypto`-val |
| Cloudflare R2 a POD nyersanyagokhoz | A csapat már a Google Drive-ot használja a grafikai munkafolyamathoz és a kézi megosztáshoz |
