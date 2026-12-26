import { cn } from "@/shared/lib/utils";

import { productTexts } from "../config/texts";
import type { Rarity } from "../model/types";

/** Ritkaság-pecsét (globals.css `.kg-seal`): a felirat és a rombusz a ritkaság színének világos árnyalata. */
export function RarityBadge({ rarity, className }: { rarity: Rarity; className?: string }) {
  return (
    <span
      className={cn("kg-seal", className)}
      style={{ "--rarity": `var(--rarity-${rarity})` } as React.CSSProperties}
    >
      {productTexts.rarity[rarity]}
    </span>
  );
}
