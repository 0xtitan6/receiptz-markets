import type { Resolution } from "../types.js";

/**
 * Second live contract: a 25 bp hike at the January 27, 2027 FOMC meeting.
 *
 * Kalshi KXFEDDECISION-27JAN-H25. On Dec 5, 2026 it was the Fed question closest
 * to 50% (YES 0.56 / 0.57; "Fed maintains rate" 0.40 / 0.41). The December 9 meeting
 * was not used: a 25 bp hike there was priced at 0.96.
 *
 * The decision is announced at 2:00 pm ET (19:00 UTC). Kalshi closes one minute earlier.
 */
export const JANUARY_2027_FED_RULE =
  "If the Federal Reserve does a Hike of 25bps on January 27, 2027, then the market resolves to Yes.";

/** Kalshi's secondary terms for the same market, Dec 5, 2026. */
export const JANUARY_2027_FED_RULE_SECONDARY =
  "The outcomes are mutually exclusive: at most one can resolve to Yes. For example, a 50-basis-point hike resolves \"Hike >25 bps\" to Yes and \"Hike 25 bps\" to No. If the scheduled FOMC meeting is canceled and does not occur on its scheduled date, \"Fed maintains rate\" resolves to Yes and all other outcomes resolve to No.";

export const JANUARY_2027_FED: Resolution = {
  series: "fed_decision",
  threshold: 25,
  comparison: "at_least",
  releaseAt: "2027-01-27T19:00:00.000Z",
  print: "first",
  question: "Will the Fed hike rates by 25 bps at its January 27, 2027 meeting?",
  rawRule: JANUARY_2027_FED_RULE,
  blsSeriesId: "",
  kalshiTicker: "KXFEDDECISION-27JAN-H25",
  polymarketEventSlug: "fed-decision-in-january-20260729233815502",
  polymarketYesSlugs: ["will-the-fed-increase-interest-rates-by-25-bps-after-the-january-2027-meeting-20260729233815506"],
  referenceMonth: "2027-01",
};

/** Every other outcome bucket in the Polymarket event: together they are the NO side. */
export const JANUARY_2027_FED_NO_SLUGS = [
  "will-there-be-no-change-in-fed-interest-rates-after-the-january-2027-meeting-20260729233815505",
  "will-the-fed-increase-interest-rates-by-50-bps-after-the-january-2027-meeting-20260729233815507",
  "will-the-fed-decrease-interest-rates-by-25-bps-after-the-january-2027-meeting-20260729233815504",
  "will-the-fed-decrease-interest-rates-by-50-bps-after-the-january-2027-meeting-20260729233815503",
];

/** The December meeting, one step earlier, as context for the agents. */
export const JANUARY_2027_FED_DECEMBER_KALSHI = "KXFEDDECISION-26DEC-H25";
