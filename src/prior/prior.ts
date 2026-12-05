import { isExcludedPandemicPeriod } from "../data/bls.js";
import { logOddsToProb, probToLogOdds } from "../logodds.js";
import type { Observation, Prior, Resolution } from "../types.js";

export interface PriorInputs {
  marketPrice: number;
  history: Observation[];
  /**
   * True when this print would have resolved YES.
   * The parser owns the predicate; the prior only counts it.
   */
  event: (current: Observation, previous: Observation | undefined) => boolean;
  /**
   * Weight on the market price, in [0, 1]. The rest goes to the base rate.
   * OPEN: the README requires a blend and does not fix this weight.
   */
  marketWeight: number;
}

/**
 * Share of usable prints that matched the contract event.
 * OPEN: recent history should count more (about the last two years).
 * This placeholder is an equal weight over the filtered sample.
 */
export function historicalBaseRate(
  history: Observation[],
  event: (current: Observation, previous: Observation | undefined) => boolean,
): number {
  let hits = 0;
  let trials = 0;
  for (let i = 0; i < history.length; i += 1) {
    const current = history[i];
    if (!current || isExcludedPandemicPeriod(current.period)) continue;
    trials += 1;
    // Previous print stays the raw predecessor, even if that month was excluded.
    if (event(current, history[i - 1])) hits += 1;
  }
  if (trials === 0) {
    throw new Error("base rate needs at least one usable observation");
  }
  return hits / trials;
}

/**
 * Blend market price and base rate in log-odds.
 * OPEN: log-odds vs raw probability is not specified. Log-odds matches the jury.
 */
export function blendPrior(input: PriorInputs): Prior {
  const { marketPrice, marketWeight } = input;
  if (marketWeight < 0 || marketWeight > 1) {
    throw new Error("marketWeight must be in [0, 1]");
  }
  const baseRate = historicalBaseRate(input.history, input.event);
  const logOdds =
    marketWeight * probToLogOdds(marketPrice) + (1 - marketWeight) * probToLogOdds(baseRate);
  return {
    probability: logOddsToProb(logOdds),
    logOdds,
    marketPrice,
    baseRate,
    marketWeight,
  };
}

/** Wire-up once history and the event predicate exist. Kept here so the pipeline has one call. */
export function computePrior(rule: Resolution, input: PriorInputs): Prior {
  void rule;
  return blendPrior(input);
}
