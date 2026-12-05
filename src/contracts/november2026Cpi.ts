import type { GateInputs, Resolution, TradeVenue } from "../types.js";

/**
 * First live contract.
 *
 * Kalshi KXCPI-26NOV-T-0.2: CPI increases by more than -0.2% in November 2026,
 * at one decimal place. The release is Thursday Dec 10, 2026, 8:30am ET.
 * Kalshi stops trading one minute earlier.
 *
 * Strike choice (Dec 5, 2026): of the KXCPI-26NOV strikes, -0.2 was priced closest
 * to 50% (YES 0.68 / 0.70). -0.1 was at 0.28 / 0.29; every strike at 0.0 or higher
 * was at 0.06 or below.
 *
 * History is the seasonally adjusted CPI-U (CUSR0000SA0). The one-month
 * percent change is computed from the index and rounded to one decimal.
 * YES when that print is greater than -0.2, which is every print of -0.1 or higher.
 */
export const NOVEMBER_2026_CPI_RULE =
  "If the Consumer Price Index (CPI) increases by more than -0.2% (single-decimal) in November 2026, then the market resolves to Yes.";

/**
 * Kalshi's secondary terms for the same market, Dec 5, 2026. The parimutuel
 * stores the primary rule, this text, and a first-print clause on chain.
 */
export const NOVEMBER_2026_CPI_RULE_SECONDARY =
  "The market will always close at 8:29 AM ET on the scheduled day of the data release (December 10, 2026). The Expiration Value is the single-decimal value published at the Source Agency. In the case of a delay in data caused by a federal government shutdown impacting the reliability of the Source Agency, the market's latest Expiration Date will be extended to the sooner of the release of the Underlying or six months after the end of the government shutdown.";

export const FIRST_PRINT_CLAUSE =
  "Only the value first published by the Bureau of Labor Statistics at the scheduled release counts. Later revisions are ignored.";

export const NOVEMBER_2026_CPI: Resolution = {
  series: "cpi",
  threshold: -0.2,
  comparison: "above",
  releaseAt: "2026-12-10T13:30:00.000Z",
  print: "first",
  question: "Will CPI rise more than -0.2% in November 2026?",
  rawRule: NOVEMBER_2026_CPI_RULE,
  blsSeriesId: "CUSR0000SA0",
  kalshiTicker: "KXCPI-26NOV-T-0.2",
  polymarketEventSlug: "november-inflation-us-monthly",
  polymarketYesSlugs: [
    "will-november-2026-cpi-mom-be-neg0pt1",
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

export const RUN_VENUE: TradeVenue = "parimutuel";

/**
 * Bankroll the quarter-Kelly fraction is applied to, in HBAR. Testnet only.
 * At the 2% cap, one trade stakes at most 2 HBAR.
 */
export const BANKROLL_HBAR = 100;

/** Below this stake the trade is logged as a pass. */
export const MIN_STAKE_HBAR = 0.1;
