/** Hard cap on bankroll fraction for a single trade. */
export const MAX_BANKROLL_FRACTION = 0.02;

/**
 * Quarter Kelly for a binary contract, sized on the fill price.
 *
 * Full Kelly for buying YES at `fillPrice` when P(YES) = `probability`:
 *   (probability − fillPrice) / (1 − fillPrice)
 * Buying NO uses P(NO) and the NO price. Negative edge sizes to zero.
 */
export function quarterKellySize(
  probability: number,
  fillPrice: number,
  side: "yes" | "no",
): number {
  if (fillPrice <= 0 || fillPrice >= 1) {
    throw new Error("fill price must be in (0, 1)");
  }
  if (probability <= 0 || probability >= 1) {
    throw new Error("probability must be in (0, 1)");
  }
  const p = side === "yes" ? probability : 1 - probability;
  const cost = side === "yes" ? fillPrice : 1 - fillPrice;
  const fullKelly = (p - cost) / (1 - cost);
  const quarter = Math.max(0, fullKelly / 4);
  return Math.min(quarter, MAX_BANKROLL_FRACTION);
}
