export const productTexts = {
  rarity: {
    common: "Gyakori",
    rare: "Ritka",
    epic: "Epikus",
    legendary: "Legendás",
  },
  /** Tárgylap-alcím: „Epikus tárgy - Gamer perifériák”. */
  itemKind: (rarityLabel: string, category?: string) =>
    category ? `${rarityLabel} tárgy - ${category}` : `${rarityLabel} tárgy`,
  onSale: "Akció",
  regularPrice: "Eredeti ár",
  lowest30Days: "Az elmúlt 30 nap legalacsonyabb ára:",
  inStock: "Raktáron",
  lowStock: (count: number) => `Már csak ${count} db`,
  onBackorder: "Előrendelhető",
  outOfStock: "Elfogyott",
  deliveryLabel: "Szállítás:",
  noImage: "Kép hamarosan",
} as const;
