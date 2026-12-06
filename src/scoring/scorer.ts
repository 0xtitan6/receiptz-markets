import { matchesThreshold } from "../parser/resolution.js";
import type { Resolution, Score } from "../types.js";

/** Brier score. 0 is perfect, 1 is maximally wrong. */
export function brierScore(forecast: number, outcome: 0 | 1): number {
  if (forecast < 0 || forecast > 1) {
    throw new Error("forecast must be in [0, 1]");
  }
  return (forecast - outcome) ** 2;
}

export interface ScoreInputs {
  /** Committed probability of YES. */
  forecast: number;
  rule: Resolution;
  /** Official first print. Revisions are ignored. */
  officialValue: number;
  outcome: 0 | 1;
}

/**
 * YES for a threshold contract is `matchesThreshold`. The Fed contract is the
 * exception: only a hike of exactly 25 bp resolves YES. A larger hike is a
 * different market.
 */
export function resolvedYes(rule: Resolution, officialValue: number): boolean {
  if (!Number.isFinite(officialValue)) throw new Error("official value must be a finite number");
  if (rule.series === "fed_decision") return officialValue === rule.threshold;
  return matchesThreshold(officialValue, rule);
}

/** Brier score for one committed probability. Closing line value is not computed. */
export function scoreForecast(input: ScoreInputs): Score {
  return {
    brier: brierScore(input.forecast, input.outcome),
    outcome: input.outcome,
    officialValue: input.officialValue,
  };
}

export function scoreBrierOnly(forecast: number, outcome: 0 | 1): number {
  return brierScore(forecast, outcome);
}
