import type { Resolution } from "../types.js";

/**
 * Fifth and sixth live contracts, chosen on Dec 5, 2026 as the questions closest to 50%
 * that both Kalshi and Polymarket list.
 *
 * - November 2026 core CPI above 0.2% month over month. Kalshi KXCPICORE-26NOV-T0.2
 *   bid/ask 0.48/0.49; Polymarket's 0.3%-and-up buckets sum to about 0.49. Released with
 *   headline CPI on Dec 10, 2026 at 8:30 am ET, so it is the first of our markets to resolve.
 * - Q4 2026 real GDP growth above 3.0% (annualized, BEA advance estimate). Kalshi
 *   KXGDP-27JAN28-T3.0 bid/ask 0.40/0.45; Polymarket's 3.0%-and-up buckets sum to about 0.48.
 *   Released Jan 28, 2027 at 8:30 am ET.
 */
export const NOVEMBER_2026_CORE_CPI_RULE =
  "If the seasonally adjusted Consumer Price Index for All Urban Consumers: All Items less Food and Energy for November 2026, as published by the Bureau of Labor Statistics, increases by above 0.2%, then the market resolves to Yes.";

/** Kalshi's secondary terms, Dec 5, 2026, plus our first-print clause. */
export const NOVEMBER_2026_CORE_CPI_RULE_SECONDARY =
  "Please note that the value of the Underlying is the single-decimal value reported by the BLS. Uses the first release on December 10, 2026; later revisions do not count.";

export const NOVEMBER_2026_CORE_CPI: Resolution = {
  series: "core_cpi",
  threshold: 0.2,
  comparison: "above",
  releaseAt: "2026-12-10T13:30:00.000Z",
  print: "first",
  question: "Will November 2026 core CPI rise more than 0.2%?",
  rawRule: NOVEMBER_2026_CORE_CPI_RULE,
  blsSeriesId: "",
  kalshiTicker: "KXCPICORE-26NOV-T0.2",
  polymarketEventSlug: "core-cpi-mom-november-2026",
  polymarketYesSlugs: [
    "will-november-2026-core-cpi-mom-be-0pt3",
    "will-november-2026-core-cpi-mom-be-0pt4",
    "will-november-2026-core-cpi-mom-be-0pt5",
    "will-november-2026-core-cpi-mom-be-0pt6",
    "will-november-2026-core-cpi-mom-be-0pt7-or-higher",
  ],
  referenceMonth: "2026-11",
};

export const NOVEMBER_2026_CORE_CPI_NO_SLUGS = [
  "will-november-2026-core-cpi-mom-be-0pt1-or-lower",
  "will-november-2026-core-cpi-mom-be-0pt2",
];

export const Q4_2026_GDP_RULE =
  "If real GDP (as measured by the BEA's seasonally adjusted and annualized Advance Estimate) increases by more than 3.0, then the market resolves to Yes.";

/**
 * Kalshi's secondary terms (Dec 5, 2026) plus a tie clause. Exactly 3.0% resolves No here and on
 * Kalshi ("more than 3.0"), but Polymarket resolves a value on a bracket edge to the higher
 * bracket, so its 3.0-3.5% bucket pays on exactly 3.0%. The YES slugs below keep that bucket
 * (there is no other way to price "3.0 and up" there), so Polymarket's YES is high by the chance
 * of a print of exactly 3.0%. The game tells the agents this, and the README lists it.
 */
export const Q4_2026_GDP_RULE_SECONDARY =
  "The value is the one-decimal Q4 2026 Advance Estimate published by the BEA on January 28, 2027; later revisions do not count. Exactly 3.0% resolves No.";

export const Q4_2026_GDP: Resolution = {
  series: "gdp",
  threshold: 3.0,
  comparison: "above",
  releaseAt: "2027-01-28T13:30:00.000Z",
  print: "first",
  question: "Will US real GDP grow more than 3.0% (annualized) in Q4 2026?",
  rawRule: Q4_2026_GDP_RULE,
  blsSeriesId: "",
  kalshiTicker: "KXGDP-27JAN28-T3.0",
  polymarketEventSlug: "us-gdp-growth-in-q4-2026",
  polymarketYesSlugs: [
    "will-us-gdp-growth-in-q4-2026-be-between-3pt0pct-and-3pt5pct",
    "will-us-gdp-growth-in-q4-2026-be-between-3pt5pct-and-4pt0pct",
    "will-us-gdp-growth-in-q4-2026-be-greater-than-4pt0pct",
  ],
  referenceMonth: "2026-10",
};

export const Q4_2026_GDP_NO_SLUGS = [
  "will-us-gdp-growth-in-q4-2026-be-less-than-1pt5pct",
  "will-us-gdp-growth-in-q4-2026-be-between-1pt5pct-and-2pt0pct",
  "will-us-gdp-growth-in-q4-2026-be-between-2pt0pct-and-2pt5pct",
  "will-us-gdp-growth-in-q4-2026-be-between-2pt5pct-and-3pt0pct",
];
