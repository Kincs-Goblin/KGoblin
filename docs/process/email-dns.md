# Tranzakciós email: feladó domain és DNS (SPF, DKIM, DMARC) brandenként

A `send-email` task (`apps/jobs`, KG-85) Resenddel küld, brandenként a brand-config `email.sender` blokkjában
megadott feladóval. A Resend csak hitelesített domainről küld, ezért minden brandhez egyszeri, **külső** beállítás
kell: domain felvétele a Resendben, DNS-rekordok a Cloudflare-ben (ADR-0008), API-kulcs a Trigger.dev env-ben.
Ez a leírás a teendőt rögzíti; a beállítást csak kifejezett jóváhagyással végezzük, agent nem írja a Resendet,
a Cloudflare-t és a Trigger.dev-et.

Forrás: Resend dokumentáció (Domains, Custom Return Path, DMARC, Send Email, Idempotency Keys), 2026-12-02-i
állapot; a külső `rua`-cím engedélyezése: RFC 7489. A rekordok pontos neve és értéke a Resend felületén, a domain
**Records** fülén jelenik meg; onnan másold, ne innen.

## Menet brandenként

1. **Domain a Resendben** (Domains → Add domain). Javasolt egy küldő aldomain (pl. `mail.<brand-domain>`): így a
   tranzakciós levelek hírneve elkülönül a gyökérdomain más levelezésétől. Ha csak aldomain van hitelesítve, a
   feladó cím is azon az aldomainen kell legyen (`rendeles@mail.<brand-domain>`). A régiót a felvételkor kell
   kiválasztani (ellenőrizendő a felületen; EU-s vásárlóknál EU-régió javasolt).
2. **SPF és visszapattanás (Return-Path):** a Resend `TXT` (SPF) és `MX` rekordot ad a Return-Path aldomainre,
   amely alapértelmezésben `send.<hitelesített domain>`; domaintől függően a rekordokat `CNAME` alakban is adhatja.
   A gyökérdomain meglévő SPF-jét nem érinti. A Return-Path a domain felvételekor dől el, **utólag nem
   módosítható** (csak a domain törlésével és újrafelvételével), ezért egyedi Return-Path-ot a felvétel előtt kell
   eldönteni.
3. **DKIM:** a Resend egy `TXT` rekordot ad (`<szelektor>._domainkey.<domain>` alakú név, a nyilvános kulccsal).
4. **Cloudflare:** a rekordokat a Resend által generált formában vedd fel. Ha a Resend `CNAME`-et ad, a proxy
   (narancs felhő) legyen kikapcsolva („DNS only”); `TXT` és `MX` rekordot a Cloudflare amúgy sem proxyz.
5. **Ellenőrzés:** a Resend felületén „Verify”; általában 15 percen belül zöld, de 72 óráig is tarthat.
6. **DMARC** (csak ha az SPF és a DKIM már zöld): `TXT` rekord `_dmarc.<domain>` néven. Kezdő érték:
   `v=DMARC1; p=none; rua=mailto:<riport-cím>;`. Ha a riportok szerint minden legitim levél átmegy, szigorítás
   `p=quarantine`-re, majd `p=reject`-re, a `rua` megtartásával. Ha a gyökérdomainen már van DMARC-rekord, az az
   aldomainre is érvényes; módosítás előtt egyeztess a domain gazdájával. Ha a `rua` cím más domainen van, mint a
   szabályzat, a fogadó domainen engedélyező rekord kell (RFC 7489 7.1:
   `<szabályzat-domain>._report._dmarc.<rua-domain>` `TXT` `v=DMARC1`), különben egyes fogadók nem küldenek riportot.
7. **API-kulcs:** a Resendben „Sending access” jogú kulcs, lehetőleg a brand domainjére korlátozva. Az értéke a
   Trigger.dev env-be kerül a brand-config `email.sender.apiKeyEnv` mezőjében megadott néven
   (pl. `RESEND_GAMER_API_KEY`); repóba, logba, ticketbe nem.
8. **Brand-config:** `email.sender` (`name`, `address`, `replyTo`, `apiKeyEnv`) a brand fájljában. Amíg ez
   hiányzik, a brand nem küld emailt (fail-closed, `JOB.CONFIG_MISSING`).

| Rekord | Típus | Név (példa) | Érték honnan |
|---|---|---|---|
| SPF | `TXT` (vagy `CNAME`) | `send.mail.<brand-domain>` | Resend → Records |
| Visszapattanás | `MX` (vagy `CNAME`) | `send.mail.<brand-domain>` | Resend → Records |
| DKIM | `TXT` (vagy `CNAME`) | `<szelektor>._domainkey.mail.<brand-domain>` | Resend → Records |
| DMARC | `TXT` | `_dmarc.mail.<brand-domain>` (vagy a gyökérdomainé) | kézzel, a fenti kezdő érték |

## Brandek állapota

| Brand | Küldő domain | Feladó (`address`) | Reply-to | Kulcs env | DNS | Állapot |
|---|---|---|---|---|---|---|
| `gamer` (KincsGoblin) | nyitott: az éles domain még nincs meg (`TODO(KG)` a `gamer.ts`-ben) | nyitott | nyitott (ügyfélszolgálati cím) | `RESEND_GAMER_API_KEY` (javasolt) | nincs beállítva | nem küld (nincs `email.sender`) |

Új brandnél a sort a brand felvételével együtt vedd fel (`kg-architecture` → `references/multi-brand.md`).
