import type { SupplierCatalogItem } from "../../../domain/suppliers";

/**
 * A fake beszállító determinisztikus katalógusa. Az EAN-ok a bolti belső (200-as) tartományból valók, érvényes
 * ellenőrzőszámmal; valódi terméket nem jelölnek. Lefedi a hiányzó EAN-t, a nulla és az ismeretlen készletet,
 * valamint a kategória és az attribútumok nélküli tételt is.
 */
export const fakeSupplierCatalog: readonly SupplierCatalogItem[] = [
  {
    supplierSku: "FAKE-KB-001",
    ean: "2000000000015",
    name: "Rúnakard TKL mechanikus billentyűzet",
    costPriceMinor: 24990,
    currency: "HUF",
    stockQuantity: 25,
    category: "keyboards",
    attributes: { Kapcsoló: "Red", Kiosztás: "HU" },
  },
  {
    supplierSku: "FAKE-MS-002",
    ean: "2000000000022",
    name: "Goblinfül vezeték nélküli egér",
    costPriceMinor: 11990,
    currency: "HUF",
    stockQuantity: 40,
    category: "mice",
    attributes: { Szín: "Fekete" },
  },
  {
    supplierSku: "FAKE-HS-003",
    ean: "2000000000039",
    name: "Kincsőrző gamer headset",
    costPriceMinor: 18490,
    currency: "HUF",
    stockQuantity: 3,
    category: "headsets",
    attributes: { Szín: "Fekete", Csatlakozás: "USB" },
  },
  {
    supplierSku: "FAKE-PD-004",
    ean: "2000000000046",
    name: "Barlangtérkép XL egérpad",
    costPriceMinor: 4990,
    currency: "HUF",
    stockQuantity: 0,
    category: "mousepads",
    attributes: { Méret: "XL" },
  },
  {
    supplierSku: "FAKE-DC-005",
    ean: "2000000000053",
    name: "Sárkánykocka dobókocka-szett",
    costPriceMinor: 2990,
    currency: "HUF",
    stockQuantity: null,
    category: "dice",
    attributes: {},
  },
  {
    supplierSku: "FAKE-FG-006",
    ean: null,
    name: "Goblinkirály gyűjtői figura",
    costPriceMinor: 15990,
    currency: "HUF",
    stockQuantity: 7,
    category: null,
    attributes: { Anyag: "Gyanta" },
  },
];
