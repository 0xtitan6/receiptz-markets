import type { Observation, SeriesId } from "../types.js";
import { NotImplemented } from "../errors.js";

/**
 * March–December 2020 are left out of base rates.
 * `period` is YYYY-MM or YYYY-MM-DD.
 */
export function isExcludedPandemicPeriod(period: string): boolean {
  const month = period.slice(0, 7);
  return month >= "2020-03" && month <= "2020-12";
}

export function usableHistory(observations: Observation[]): Observation[] {
  return observations.filter((obs) => !isExcludedPandemicPeriod(obs.period));
}

/**
 * Pull the BLS (or DOL, for claims) history for a series.
 * api.bls.gov is the source. www.bls.gov blocks automated clients and can lag.
 * Series IDs stay with the caller: confirm each one against the contract
 * (first print, seasonal adjustment, month-over-month vs level).
 */
export async function fetchHistory(series: SeriesId): Promise<Observation[]> {
  void series;
  throw new NotImplemented("data/bls");
}
