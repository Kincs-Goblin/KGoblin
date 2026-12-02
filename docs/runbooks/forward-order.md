# Runbook: rendelés-továbbítás (`forward-order`) kézi kezelése

A `forward-order` task (`apps/jobs/src/trigger/forward-order.ts`, KG-73) a fizetett Woo-rendelést továbbítja a
beszállítónak. Bizonytalan kimenet után **szándékosan nem küld újra automatikusan**, mert egy elveszett válasz mögött
létrejött beszállítói rendelés lehet, és a vak újraküldés dupla rendelést (pénzügyi kárt) okozna. Ez a runbook a
kézi ellenőrzés és újraküldés lépéseit írja le.

## Mikor kell

- Riasztás (`reportTaskFailure`, egyelőre `console.error` JSON a Trigger.dev logban; a Sentry a KG-88) `taskId:
  "forward-order"` mellett az alábbi kódok egyikével.
- A webhook-napló (`apps/web`) `code: "JOBS.TRIGGER_FAILED"` sora („`[woo-webhook] order-paid task indítása sikertelen`”):
  a task el sem indult. Helye: Cloudflare dashboard → Workers → a brand Workere (demón `kincsgoblin`) → Logs
  (Workers Logs), keresés a `JOBS.TRIGGER_FAILED` kódra; a sorban a `brandId` és az `orderId`.
- A Woo-rendelés belső megjegyzése „Beszállítói továbbítás: …” kezdetű hibát jelez.

## Állapot a Woo-rendelésen (egyéni mezők)

| Meta kulcs | Jelentés |
|---|---|
| `kg_forward_status` | `forward_pending` (a küldés elindult, eredmény nincs rögzítve), `forward_not_sent` (biztosan nem ment el), `forward_uncertain`, `forward_rejected`, `forwarded` |
| `kg_supplier_order_id` | a beszállítói rendelés-azonosító; ha ki van töltve, a task soha többé nem hívja a beszállítót |
| `kg_supplier_forwarded_at` | a rögzítés ideje (ISO 8601, UTC) |

A beszállító felé küldött saját hivatkozás mindig `forward-order:<brand>:<orderId>` (pl. `forward-order:gamer:1234`).

## Hibakód → teendő

| Kód | Mit jelent | Teendő |
|---|---|---|
| `SUPPLIER.ORDER_FORWARD_UNCERTAIN` | a kérés elérhette a beszállítót, de nincs egyértelmű válasz (vagy egy korábbi küldés félbeszakadt) | 1-3. lépés |
| `FORWARD.RECORD_FAILED` | a beszállítói rendelés létrejött, de az azonosító nem került a Woo-ba | az azonosító a Trigger.dev run logjában (`Forward order failed` → `reason`); 3a. lépés |
| `SUPPLIER.ORDER_REJECTED` | a beszállító elutasította (pl. készlethiány, ismeretlen SKU) | ügyintézés (vásárló, beszállító); ha újra küldhető, 4. lépés |
| `FORWARD.ORDER_INVALID` | a rendelésből nem képezhető beszállítói rendelés; nem ment el semmi. Okok: SKU nélküli tétel (sem `_kg_supplier_sku` termék-meta, sem Woo-SKU), más beszállító terméke (a termék `_kg_supplier` metája nem a futó `SUPPLIER_ADAPTER`), beszállítói termék variációja, hiányos cím | a megjegyzésben szereplő ok javítása a Woo-ban (vagy a rendelés kézi intézése, ha más beszállítóé), majd 4. lépés |
| `SUPPLIER.UNAVAILABLE` | küldés előtti hiba, az automatikus újrapróbák elfogytak; biztosan nem ment el | a beszállító elérhetősége után 4. lépés |
| `FORWARD.ORDER_NOT_PAID`, `FORWARD.ORDER_NOT_FOUND` | a rendelés nem `processing` (pl. `pending`, `on-hold`, `completed`), vagy nincs meg | ellenőrzés; ha a rendelés mégis továbbítandó, `processing` állapot után 4. lépés |
| `JOB.CONFIG_MISSING` | hiányzó env (pl. `SUPPLIER_ADAPTER`, `WOO_<BRAND>_*`) | a Trigger.dev env javítása, majd 4. lépés |

A `cancelled`, `refunded` és `failed` rendelést a task riasztás nélkül kihagyja (kimenet: `skipped_closed`).

## Lépések

1. **Azonosítás.** A riasztás `runId`-jával nyisd meg a futást a Trigger.dev dashboardon; a payloadban a `brandId` és az
   `orderId`. A Woo adminban nyisd meg a rendelést: megjegyzések, egyéni mezők (`kg_forward_status`).
2. **Ellenőrzés a beszállítónál** a `forward-order:<brand>:<orderId>` hivatkozással (a beszállító felületén vagy
   ügyfélszolgálatán). A demón a fake beszállítónak nincs felülete: ott a 4. lépés keresése dönt.
3. **Döntés:**
   - **3a. A rendelés megvan a beszállítónál:** ne küldd újra. Indíts kézi újraküldést (4. lépés): a task előbb a
     hivatkozással keres, és ha megtalálja, csak rögzíti az azonosítót. Ha a keresés sem ad választ, a Woo adminban
     kézzel töltsd ki: `kg_supplier_order_id` = a beszállítói azonosító, `kg_supplier_forwarded_at` = az idő,
     `kg_forward_status` = `forwarded`, és írj belső megjegyzést.
   - **3b. A rendelés biztosan nincs meg a beszállítónál:** kézi újraküldés (4. lépés).
4. **Kézi újraküldés:** Trigger.dev dashboard → a megfelelő környezet (demo vagy éles) → `forward-order` task →
   **Test** → payload:
   ```json
   { "brandId": "gamer", "orderId": 1234, "manualRetry": true }
   ```
   - A kézi futás bármilyen állapotból előbb `forward_pending` jelölést ír, majd a hivatkozással keres a beszállítónál,
     és csak „nincs ilyen rendelés” válasznál küld. Ha a keresés nem egyértelmű (időtúllépés, hiba), nem küld: a
     rendelés `forward_uncertain` lesz, és riasztás megy.
   - A `manualRetry` csak a futás első kísérletében érvényes. Ha a kézi futás bármilyen okból újrapróbálódik
     (összeomlás, átmeneti Woo- vagy beszállítói hiba), a Trigger.dev-újrapróba az automatikus szabályt követi:
     `forward_pending` vagy `forward_uncertain` állapotból nem küld, és a futás hibával zárul. Ilyenkor újra az 1-3. lépés
     jön, és szükség esetén új kézi futás.
   - A task összesen egyszerre egy futást enged (`concurrency.total: 1`), így a dashboard-futás nem fut párhuzamosan
     egy automatikussal.
   - Ha a task el sem indult (webhook-napló), és a rendelésen nincs `kg_forward_status`, a payload `manualRetry`
     nélkül is elég: `{ "brandId": "gamer", "orderId": 1234 }`.
5. **Ellenőrzés:** a futás `Completed`, a kimenet `outcome` mezője `forwarded` vagy `recovered`; a Woo-rendelésen
   `kg_forward_status` = `forwarded`, kitöltött `kg_supplier_order_id`, és új belső megjegyzés.

## Amit ne csinálj

- Ne töröld vagy írd át a `kg_forward_status`-t azért, hogy az automatikus futás „újrainduljon”: ez pontosan a vak
  újraküldés, amit a task tilt.
- Ne indíts `manualRetry` futást, amíg a 2. lépés nem zárult le (kivéve: a task el sem indult).
- Ne küldj rendelést kézzel a beszállítónak a task megkerülésével: akkor a Woo-ban nincs nyoma, és egy későbbi futás
  dupla rendelést adhat. Ha mégis így történt, azonnal rögzítsd a 3a. lépés szerint.

## Ismert korlátok

- A riasztás egyelőre log (`reportTaskFailure`); a Sentry-bekötés a KG-88.
- A kimaradt webhook-indítást (`JOBS.TRIGGER_FAILED`) csak a Workers-log jelzi, automatikus pótlás nincs. Élesítés előtt
  kell: ütemezett egyeztető futás (a `kg_forward_status` nélküli `processing` rendelések pótlása) és log-alapú riasztás
  erre a kódra (követő ticket).
- A Trigger.dev idempotencia-kulcs (`forward-order:<brand>:<orderId>`) alapértelmezett élettartama 30 nap; utána egy
  újabb `processing` webhook új futást indít, de a Woo-meta miatt az sem küld újra (már továbbított vagy bizonytalan
  rendelésnél nincs beszállítói hívás).
- Valódi beszállítónál (KG-72) a hivatkozás szerinti keresés késhet a rendelés létrejöttéhez képest, ezért a 2. lépés
  (ellenőrzés a beszállító felületén) nem hagyható ki.
