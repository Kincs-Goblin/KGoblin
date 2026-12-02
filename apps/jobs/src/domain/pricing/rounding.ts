import { AppError } from "../errors";
import { addMinor } from "./integer";

export type RoundingTier = {
  /** A sáv felső határa (kizáró), minor unitban; az utolsó sávnál nincs. */
  belowMinor?: number | undefined;
  step: number;
  ending: number;
};

/**
 * A legkisebb, `amount`-nál nem kisebb ár, amely `step` szerint `ending`-re végződik (mindig felfelé, így a
 * kerekítés az árrést nem csökkenti). Pl. `step: 1000, ending: 990`: 41 000 → 41 990, 41 991 → 42 990.
 */
export function roundUpToEnding(amount: number, step: number, ending: number): number {
  const remainder = amount % step;
  const increment = (ending - remainder + step) % step;
  return addMinor(amount, increment);
}

/** Az ár sávja a nem kerekített ár alapján: az első sáv, amelynek határa nagyobb az árnál. */
export function selectRoundingTier(amount: number, tiers: readonly RoundingTier[]): RoundingTier {
  const tier = tiers.find((t) => t.belowMinor === undefined || amount < t.belowMinor);
  if (!tier) {
    // A brand-config séma garantálja a határ nélküli utolsó sávot; ide csak sémán kívüli config juthat.
    throw new AppError("PRICING.CONFIG_MISSING", {
      internalReason: "Hiányzik a határ nélküli utolsó kerekítési sáv.",
    });
  }
  return tier;
}

export function roundPrice(amount: number, tiers: readonly RoundingTier[]): number {
  const tier = selectRoundingTier(amount, tiers);
  return roundUpToEnding(amount, tier.step, tier.ending);
}
