import type { GateInputs, Resolution, TradeVenue } from "../types.js";

/**
 * First live contract.
 *
 * Kalshi KXCPI-26NOV-T-0.1: CPI increases by more than -0.1% in November 2026,
 * at one decimal place. The release is Thursday Dec 10, 2026, 8:30am ET.
 * Kalshi stops trading one minute earlier.
 *
 * History is the seasonally adjusted CPI-U (CUSR0000SA0). The one-month
 * percent change is computed from the index and rounded to one decimal.
 * YES when that print is greater than -0.1, which is every print of 0.0 or higher.
 */
export const NOVEMBER_2026_CPI_RULE =
  "If the Consumer Price Index (CPI) increases by more than -0.1% (single-decimal) in November 2026, then the market resolves to Yes.";

export const NOVEMBER_2026_CPI: Resolution = {
  series: "cpi",
  threshold: -0.1,
  comparison: "above",
  releaseAt: "2026-12-10T13:30:00.000Z",
  print: "first",
  question: "Will CPI rise more than -0.1% in November 2026?",
  rawRule: NOVEMBER_2026_CPI_RULE,
  blsSeriesId: "CUSR0000SA0",
  kalshiTicker: "KXCPI-26NOV-T-0.1",
  polymarketEventSlug: "november-inflation-us-monthly",
  polymarketYesSlugs: [
    "will-november-2026-cpi-mom-be-0pt0",
    "will-november-2026-cpi-mom-be-0pt1",
    "will-november-2026-cpi-mom-be-0pt2",
    "will-november-2026-cpi-mom-be-0pt3",
    "will-november-2026-cpi-mom-be-0pt4",
    "will-november-2026-cpi-mom-be-0pt5",
    "will-november-2026-cpi-mom-be-0pt6-or-higher",
  ],
  referenceMonth: "2026-11",
};

/** Weight on the market price. The rest of the prior is the historical base rate. */
export const MARKET_WEIGHT = 0.5;

/** README gate constants, in probability units. Price and jury spread are filled in live. */
export const RUN_GATE: Omit<GateInputs, "price" | "disagreement"> = {
  feeRate: 0.02,
  slippage: 0.008,
  safetyMargin: 0.005,
  k: 1,
};

export const RUN_VENUE: TradeVenue = "mimir";
