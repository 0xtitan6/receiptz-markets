import { NotImplemented } from "../errors.js";
import type { CommittedForecast, Resolution, Score } from "../types.js";

/** Brier score. 0 is perfect, 1 is maximally wrong. */
export function brierScore(forecast: number, outcome: 0 | 1): number {
  if (forecast < 0 || forecast > 1) {
    throw new Error("forecast must be in [0, 1]");
  }
  return (forecast - outcome) ** 2;
}

export interface ScoreInputs {
  forecast: CommittedForecast;
  rule: Resolution;
  /** Official first print. Revisions are ignored. */
  officialValue: number;
  outcome: 0 | 1;
  /** Market price at the end of the pre-release window. */
  closingPrice: number;
}

/**
 * Capture the first print, hash it to HCS, then score.
 * Closing line value stays unimplemented until its definition is pinned.
 * Only the statistical prior is backtested. LLM forecasts already know the past.
 */
export function scoreForecast(input: ScoreInputs): Score {
  void input.rule;
  void input.officialValue;
  throw new NotImplemented("scoring/scorer closing line value");
}

export function scoreBrierOnly(forecast: number, outcome: 0 | 1): number {
  return brierScore(forecast, outcome);
}
