export type HideOnScrollOptions = {
  /** E fölött (px) a menü mindig látszik, pl. a lap tetején. */
  revealAbove: number;
  /** Ennyi px-nél kisebb görgetés nem vált állapotot (remegés ellen). */
  tolerance: number;
};

export const hideOnScrollDefaults: HideOnScrollOptions = { revealAbove: 80, tolerance: 6 };

/**
 * A fejléc menüsorának új állapota görgetés után: lefelé görgetve elrejtjük, felfelé görgetve vagy a lap
 * tetején megmutatjuk; a tűrésnél kisebb elmozdulás nem vált.
 */
export function nextHidden(
  hidden: boolean,
  previousY: number,
  currentY: number,
  { revealAbove, tolerance }: HideOnScrollOptions = hideOnScrollDefaults,
): boolean {
  if (currentY <= revealAbove) return false;
  const delta = currentY - previousY;
  if (delta > tolerance) return true;
  if (delta < -tolerance) return false;
  return hidden;
}
