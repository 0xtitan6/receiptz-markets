import type { Resolution } from "../types.js";

/**
 * Seventh live contract, chosen on Dec 6, 2026 as a question both Kalshi and Polymarket list
 * near 50% that the agents had not played: November 2026 core PCE above 0.2% month over month.
 * Kalshi KXPCECORE-26NOV-T0.2 bid/ask 0.49/0.57; Polymarket's 0.3%-and-up buckets sum to about
 * 0.49. Released by the BEA on Dec 23, 2026 at 8:30 am ET.
 */
export const NOVEMBER_2026_CORE_PCE_RULE =
  "If the (single-decimal) month-over-month percent change in the Personal Consumption Expenditures Price Index excluding food and energy is above 0.2% in November 2026 according to the Bureau of Economic Analysis, then the market resolves to Yes.";

/** Our first-print clause. Polymarket puts exactly 0.2% in its own bucket, so 0.2% resolves No on both. */
export const NOVEMBER_2026_CORE_PCE_RULE_SECONDARY =
  "Uses the BEA Personal Income and Outlays release scheduled for December 23, 2026; later revisions do not count. Exactly 0.2% resolves No.";

export const NOVEMBER_2026_CORE_PCE: Resolution = {
  series: "core_pce",
  threshold: 0.2,
  comparison: "above",
  releaseAt: "2026-12-23T13:30:00.000Z",
  print: "first",
  question: "Will November 2026 core PCE prices rise more than 0.2%?",
  rawRule: NOVEMBER_2026_CORE_PCE_RULE,
  blsSeriesId: "",
  kalshiTicker: "KXPCECORE-26NOV-T0.2",
  polymarketEventSlug: "core-pce-mom-november-2026",
  polymarketYesSlugs: [
    "will-core-pce-mom-be-0pt3-in-november",
    "will-core-pce-mom-be-0pt4-in-november",
    "will-core-pce-mom-be-0pt5-in-november",
    "will-core-pce-mom-be-0pt6-or-more-in-november",
  ],
  referenceMonth: "2026-11",
};

export const NOVEMBER_2026_CORE_PCE_NO_SLUGS = [
  "will-core-pce-mom-be-0pt0-or-less-in-november",
  "will-core-pce-mom-be-0pt1-in-november",
  "will-core-pce-mom-be-0pt2-in-november",
];
