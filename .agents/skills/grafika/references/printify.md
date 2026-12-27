# Printify-feltöltés

Csak kifejezett kérésre. A `scripts/upload-to-printify.ts` éles termékeket hoz létre a Printify-fiókban.

## Előtte

- `PRINTIFY_API_TOKEN` az `.env.local`-ban (Printify: *Connections → API → Generate Token*). Az értékét ne írd ki.
- A nyomdakész fájlok és a `ready-for-print/manifest.json` mentve a Drive-ra (`scripts/backup-pod-assets.ts`).
- **A szkript rögzített értékekkel dolgozik:** póló Gildan 5000 (`6`) elöl, pulóver Gildan SF500 (`1525`) **hátul**, nyomda OPT
  OnDemand CZ (`30`), és az eladási ár is a kódban van, nem a `manifest.json` `suggested_prices_huf` mezőjéből jön. Futtatás
  előtt mondd el ezeket, és kérdezd meg, maradnak-e.
- A pulóver elejére nagy álló grafika nem fér a kenguruzseb miatt; a részletek és a nyomatméretek:
  `docs/brand/pod-pipeline-overview.md` 3. pont.

## Menete

1. Vedd fel a kész darabokat a `ready-for-print/manifest.json` `designs` listájába (`id`, `title`, `type`, `files`, `mockups`).
2. Futtasd a feltöltő szkriptet. Ez feltölti a képet, létrehozza a terméket, és a kapott `product_id`-t visszaírja a manifestbe.
3. Futtasd újra a mentést `--overwrite` kapcsolóval, hogy a Drive-on is a friss manifest legyen.
4. Jelentsd, mi jött létre. A termékek a Printify *My Products* listájában jelennek meg.
