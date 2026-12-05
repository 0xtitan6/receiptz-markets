import type { Resolution } from "../types.js";

/**
 * Third and fourth live contracts: the December 2026 jobs report, released
 * Friday January 8, 2027 at 8:30 am ET (13:30 UTC). Kalshi closes one minute earlier.
 *
 * Chosen on Dec 5, 2026 as the labor questions closest to 50%:
 * KXPAYROLLS-26DEC-T75000 mid 0.505, KXU3-26DEC-T4.0 mid 0.37.
 */
const JOBS_RELEASE = "2027-01-08T13:30:00.000Z";

export const DECEMBER_2026_PAYROLLS_RULE =
  "If the increase in total non-farm payroll employment is above 75,000 as reported by the Bureau of Labor Statistics Monthly Employment Situation Report for the month of December 2026, then the market resolves to Yes.";

/** Our addition so the on-chain rule is unambiguous; Polymarket's 75k-100k bucket also takes exactly 75k. */
export const DECEMBER_2026_PAYROLLS_RULE_SECONDARY =
  "Uses the first release on January 8, 2027; later revisions do not count. A change of exactly 75,000 resolves No.";

export const DECEMBER_2026_PAYROLLS: Resolution = {
  series: "payrolls",
  threshold: 75_000,
  comparison: "above",
  releaseAt: JOBS_RELEASE,
  print: "first",
  question: "Will the US add more than 75,000 jobs in December 2026?",
  rawRule: DECEMBER_2026_PAYROLLS_RULE,
  blsSeriesId: "",
  kalshiTicker: "KXPAYROLLS-26DEC-T75000",
  polymarketEventSlug: "how-many-jobs-added-in-december-20270108",
  polymarketYesSlugs: [
    "will-the-us-add-between-75k-and-100k-jobs-in-december-20270108",
    "will-the-us-add-between-100k-and-125k-jobs-in-december-20270108",
    "will-the-us-add-at-least-125k-jobs-in-december-20270108",
  ],
  referenceMonth: "2026-12",
};

export const DECEMBER_2026_PAYROLLS_NO_SLUGS = [
  "will-the-us-lose-jobs-in-december-20270108",
  "will-the-us-add-between-0-and-25k-jobs-in-december-20270108",
  "will-the-us-add-between-25k-and-50k-jobs-in-december-20270108",
  "will-the-us-add-between-50k-and-75k-jobs-in-december-20270108",
];

export const DECEMBER_2026_UNEMPLOYMENT_RULE =
  "If the seasonally adjusted unemployment rate (U-3) reported by the Bureau of Labor Statistics in the Employment Situation Report is above 4.0% in December 2026, then the market resolves to Yes.";

/** Kalshi's secondary terms, Dec 5, 2026. */
export const DECEMBER_2026_UNEMPLOYMENT_RULE_SECONDARY =
  "Use the \"Unemployment rate\" row in Summary Table A (\"Household data, seasonally adjusted\") for the reference month. Use the percentage as published to one decimal place in the first official, non-preliminary release.";

export const DECEMBER_2026_UNEMPLOYMENT: Resolution = {
  series: "unemployment",
  threshold: 4.0,
  comparison: "above",
  releaseAt: JOBS_RELEASE,
  print: "first",
  question: "Will the US unemployment rate be above 4.0% in December 2026?",
  rawRule: DECEMBER_2026_UNEMPLOYMENT_RULE,
  blsSeriesId: "",
  kalshiTicker: "KXU3-26DEC-T4.0",
  polymarketEventSlug: "december-unemployment-rate-20270108",
  polymarketYesSlugs: [
    "will-the-december-2026-unemployment-rate-be-4pt1",
    "will-the-december-2026-unemployment-rate-be-4pt2",
  ],
  referenceMonth: "2026-12",
};

export const DECEMBER_2026_UNEMPLOYMENT_NO_SLUGS = [
  "will-the-december-2026-unemployment-rate-be-3pt8",
  "will-the-december-2026-unemployment-rate-be-3pt9",
  "will-the-december-2026-unemployment-rate-be-4pt0",
];
