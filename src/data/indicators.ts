import { NotImplemented } from "../errors.js";
import type { LeadingIndicators, SeriesId } from "../types.js";

/**
 * Leading indicators that are allowed into the prior's context:
 * weekly jobless claims for every labor release, and the Cleveland Fed
 * inflation nowcast for CPI. Indeed postings are intentionally absent;
 * their correlation changes sign.
 */
export async function fetchLeadingIndicators(series: SeriesId): Promise<LeadingIndicators> {
  void series;
  throw new NotImplemented("data/indicators");
}
