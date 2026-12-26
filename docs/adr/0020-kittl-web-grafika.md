# ADR-0020: Kittl a webes brand-grafikákhoz, a repóban tárolt assetekkel

- Állapot: elfogadott
- Dátum: 2026-12-04
- Döntéshozók: SMark2256
- Jóváhagyás: SMark2256, 2026-12-04, opciós kérdések válasza az agent-sessionben („Kittl csak tervezőeszköz,
  repóba exportálva”, team: KincsGoblin, betűk: Cinzel + Alegreya, új `kg-brand-design` skill); a kérdések szövege
  a PR-ban
- Ticket: nincs (a Redesign 2.0-hoz még nem tartozik Jira-ticket)

## Kontextus

- A gamer brand Redesign 2.0 („Tekercs”, `docs/brand/redesign-scroll-terv.md`) saját festett grafikákra épül:
  pergamen, faragott faoszlop, tekercs, hero, lebegő kövek és bájitalok. Ezeket a felhasználó Kittl-ben kérte.
- A Kittl MCP már használatban van a pólógrafikákhoz (`grafika` skill, Mark's Team), de a `kg-stack` nem
  rögzítette, és webes asset-útról nem volt döntés. A `kg-stack` szerint a Képek sor a Woo médiatár + Cloudflare
  (ADR-0013); az a termékképekről szól, nem a brand saját díszítő grafikáiról.
- A Kittl CDN (`cache.kittl.com`) URL-jei felhasználói fiókhoz kötöttek; futásidőben nem szeretnénk tőlük függeni.

## Döntés

1. **A Kittl tervezőeszköz**, futásidejű függőség nincs. A kész grafikák exportálva, optimalizálva (WebP, a
   lebegő tárgyak animált SVG-ként) a repóba kerülnek: `apps/web/public/brands/<brand>/<téma>/`.
2. A brand-config `theme.assets` opcionális mezője hivatkozik rájuk; a séma csak `/brands/<brand>/…` alatti
   `webp|avif|png|svg` útvonalat enged (nincs külső host, nincs `url()`-törés). A `BrandThemeStyle` CSS-változóként
   (`--asset-*`) adja ki őket. A `proxy.ts` a `/brands/` útvonalat nem írja át brand-oldalra.
3. **Kittl team:** a webes grafikák a **KincsGoblin** teamben készülnek (közös hely mindkét fejlesztőnek). A
   pólógrafikák maradnak a Mark's Teamben (`grafika` skill). A Redesign 2.0 próbagrafikái a felhasználó
   jóváhagyásával a Mark's Teamben készültek, mert a KincsGoblin teamben nem volt token; a forrás-azonosítók a
   `docs/brand/assets/scroll-manifest.json`-ban vannak.
4. **Betűk:** a webre csak OFL Google Font mehet (ADR-0004); a Kittl saját fontjai csak Kittl-exportban
   szerepelhetnek. Új font-kulcsok: `cinzel-decorative`, `alegreya`.
5. A webes grafika-munkafolyamat (prompt-sablon, export, optimalizálás, elnevezés, IP-szabályok) a
   `kg-brand-design` skillben van.

## Következmények

- A grafikák verziózottak és a Workers asset-tárolójából szolgálódnak ki; a Kittl-fiók megszűnése nem érinti az
  oldalt. Cserébe a repó mérete nő (Redesign 2.0: kb. 1,4 MB grafika).
- A WebP-konverzió és a fénypontok SVG-be emelése a próbakörben helyi Pillow-szkripttel készült; a repóba vitt
  eszköz (pl. dev-only `sharp`) külön stack-döntés, addig a `kg-brand-design` kézi lépésként írja le.
- A Kittl AI-képek kereskedelmi felhasználását a KincsGoblin team csomagjában ellenőrizni kell, mielőtt a grafikák
  élesbe mennek.
- Frissítve: `kg-stack` (új sor: Brand-grafikák), `AGENTS.md` (Stack röviden, Skillek, repo-térkép), új
  `kg-brand-design` skill, `grafika` skill (mutató), `kg-architecture` multi-brand (Téma).

## Mérlegelt alternatívák

| Alternatíva | Miért nem |
| ----------- | --------- |
| Woo médiatárba feltöltve | A téma-asset a commerce-backendhez kötődne, és lokálisan Docker nélkül nem látszana |
| Kittl CDN-ről hotlinkelve | Fiókhoz kötött URL, nincs verziózás, futásidejű külső függőség |
| Kép-CDN (R2 / Cloudinary) most | Külön stack-változás, a mostani mennyiséghez nem kell |
