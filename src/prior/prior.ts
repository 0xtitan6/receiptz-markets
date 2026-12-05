import { isExcludedPandemicPeriod, periodIndex } from "../data/bls.js";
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
   * The README requires a blend and does not fix this weight. The run passes it in.
   */
  marketWeight: number;
}

/** A print from two years ago keeps half the weight of the latest print. */
export const BASE_RATE_HALF_LIFE_MONTHS = 24;

/**
 * Weighted share of usable prints that matched the contract.
 * March–December 2020 stay out. Age is measured from the newest print in the sample.
 */
export function historicalBaseRate(
  history: Observation[],
  event: (current: Observation, previous: Observation | undefined) => boolean,
): number {
  if (history.length === 0) throw new Error("base rate needs history");
  const newest = Math.max(...history.map((obs) => periodIndex(obs.period)));
  const ordered = [...history].sort((a, b) => periodIndex(a.period) - periodIndex(b.period));
  let hits = 0;
  let mass = 0;
  for (let i = 0; i < ordered.length; i += 1) {
    const current = ordered[i];
    if (!current || isExcludedPandemicPeriod(current.period)) continue;
    const age = newest - periodIndex(current.period);
    const weight = 2 ** (-age / BASE_RATE_HALF_LIFE_MONTHS);
    mass += weight;
    if (event(current, ordered[i - 1])) hits += weight;
  }
  if (mass === 0) throw new Error("base rate needs at least one usable observation");
  return hits / mass;
}

/**
 * Blend market price and base rate in log-odds.
 * Log-odds is the blend used for this run because the jury also speaks log-odds.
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

export function computePrior(rule: Resolution, input: PriorInputs): Prior {
  void rule;
  return blendPrior(input);
}
