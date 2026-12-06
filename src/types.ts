/** Scheduled releases this agent is built to forecast. */
export type SeriesId = "unemployment" | "payrolls" | "cpi" | "core_cpi" | "core_pce" | "gdp" | "jobless_claims" | "fed_decision";

/** Kalshi and Polymarket are price sources only. No orders go there. */
export type PriceVenue = "kalshi" | "polymarket";

/** On-chain venue is still open: Mimir's testnet market, or a minimal parimutuel. */
export type TradeVenue = "mimir" | "parimutuel";

export interface Resolution {
  series: SeriesId;
  /** Contract threshold in the series' own units (rate points, jobs, index, claims). */
  threshold: number;
  /** Direction the YES side needs, relative to `threshold`. */
  comparison: "above" | "below" | "at_least" | "at_most";
  /** ISO timestamp of the scheduled government release. */
  releaseAt: string;
  /** Later revisions are ignored. Matches Kalshi's first-print terms. */
  print: "first";
  question: string;
  rawRule: string;
  /** BLS series id used to build the base rate. */
  blsSeriesId: string;
  kalshiTicker: string;
  polymarketEventSlug: string;
  /**
   * Polymarket bucket slugs that together match this contract's YES side.
   * Exact-print buckets are not the same market as a Kalshi threshold.
   */
  polymarketYesSlugs: string[];
  /** Reference month for the Cleveland Fed nowcast, YYYY-MM. */
  referenceMonth: string;
}

export interface MarketQuote {
  venue: PriceVenue;
  marketId: string;
  /** Implied probability of YES, in (0, 1). */
  price: number;
  asOf: string;
}

export interface ConsensusPrice {
  /** Single benchmark probability used as the market input to the prior. */
  price: number;
  quotes: MarketQuote[];
}

export interface Observation {
  /** YYYY-MM for monthly series, or YYYY-MM-DD for weekly claims. */
  period: string;
  value: number;
}

export interface LeadingIndicators {
  /** Weekly initial claims. Used for every labor release. */
  joblessClaims?: Observation[];
  /** Cleveland Fed inflation nowcast. CPI contracts only. */
  cpiNowcast?: number;
}

export interface Prior {
  probability: number;
  logOdds: number;
  marketPrice: number;
  baseRate: number;
  /** Weight on the market price. The complementary weight is on the base rate. */
  marketWeight: number;
}

export interface JuryVote {
  model: string;
  /** Requested adjustment in log-odds, before the cap. */
  requestedDeltaLogOdds: number;
  /** Adjustment actually applied. About ±1.0 to ±1.5. */
  appliedDeltaLogOdds: number;
  capped: boolean;
  /** sha256 of the juror's reasoning. The text itself stays off HCS. */
  reasoningHash: string;
}

export interface JuryResult {
  votes: JuryVote[];
  /** Median of the capped log-odds adjustments. Not extremized. */
  medianDeltaLogOdds: number;
  probability: number;
  /** Max minus min of the jurors' probabilities, in (0, 1). Feeds the trade gate. */
  disagreement: number;
}

/** What HCS stores for the attested forecast: hashes, not the prompt or completion. */
export interface Attestation {
  modelId: string;
  /** sha256 of the request body. */
  requestHash: string;
  /** sha256 of the response body. */
  responseHash: string;
  /** Model-level TEE signature over model_id : requestHash : responseHash. */
  signature?: string;
  /** Signer recovered from the signature (EIP-191), checked against the attested key. */
  signer?: string;
}

export interface CommittedForecast {
  id: string;
  probability: number;
  prior: Prior;
  jury: JuryResult;
  attestation: Attestation;
  committedAt: string;
}

export interface GateInputs {
  /** Quoted YES price, in (0, 1). */
  price: number;
  /** Venue fee as a fraction of price. The README example uses 0.02. */
  feeRate: number;
  /** Expected slippage, in probability units. 0.8 points → 0.008. */
  slippage: number;
  /** Extra safety margin, in probability units. 0.5 points → 0.005. */
  safetyMargin: number;
  /** Jury probability spread, in probability units. 4 points → 0.04. */
  disagreement: number;
  /** Multiplier on jury disagreement. The README example uses 1. */
  k: number;
}

export type TradeAction = "trade" | "pass";

export interface TradeDecision {
  action: TradeAction;
  /** Signed edge in probability units. Positive means the forecast is above the price. */
  edge: number;
  /** Minimum |edge| required to trade. */
  gate: number;
  side?: "yes" | "no";
  /** Fraction of bankroll. Quarter Kelly, then capped at 2%. */
  size?: number;
  /** Price the size was computed on. Fill, not the quote, once a fill exists. */
  fillPrice?: number;
  reason: string;
}

export type HcsKind = "forecast" | "trade" | "pass" | "release" | "score" | "bet" | "decision" | "polymarket" | "retire";

/**
 * Audit-log payload. Keep it under 1,024 bytes per HCS chunk.
 * Jury reasoning is referenced by hash only.
 */
export interface HcsLogMessage {
  kind: HcsKind;
  forecastId: string;
  committedAt: string;
  probability?: number;
  modelId?: string;
  requestHash?: string;
  responseHash?: string;
  action?: TradeAction;
  edge?: number;
  gate?: number;
  /** sha256 of the official first-print number captured at release. */
  releaseHash?: string;
  brier?: number;
  closingLineValue?: number;
  /** Short decision note. Omitted if the payload would exceed 1,024 bytes. */
  note?: string;
  /** TEE or gateway signature. Omitted when it does not fit in one HCS chunk. */
  signature?: string;
  /** Address recovered from `signature` over "modelId:requestHash:responseHash". */
  signer?: string;
  /** Benchmark price from Kalshi and Polymarket (price data only). */
  marketPrice?: number;
  /** Implied YES price on the trade venue when the decision was made. */
  venuePrice?: number;
  side?: "yes" | "no";
  /** Stake in HBAR. On a forecast message this is the planned stake. */
  stakeHbar?: number;
  fillPrice?: number;
  /** Sequence number of the forecast message a trade or pass belongs to. */
  forecastSeq?: number;
  /** Hedera transaction id of the trade. */
  txId?: string;
  /** Contract id and market id on the trade venue, "0.0.x#n". */
  market?: string;
  /** True when the run bypassed the trade window with --demo. */
  demo?: boolean;
  /** Game: season, run id, round number and the agent that acted. */
  season?: number;
  game?: string;
  round?: number;
  /** sha256 of the agent's reasoning text. The text stays off HCS. */
  reasoningHash?: string;
  agent?: string;
  /** Game decision: stake-weighted swarm probability and the agents' spread. */
  swarmProbability?: number;
  /** Forecast fee the agent paid the operator, and its transaction id. */
  feeHbar?: number;
  feeTxId?: string;
  /** Agent balance in HBAR when it was read (retirement checks). */
  balanceHbar?: number;
  /** Proposed Polymarket order, short form, e.g. "YES 3 USDC over 3 buckets". */
  order?: string;
  /** Release and score messages: how the market resolved and the official first print. */
  outcome?: "yes" | "no" | "void";
  officialValue?: number;
  /** Score messages: forecasts scored, the outside price's Brier at the same moments, payout and P&L. */
  forecasts?: number;
  benchmarkBrier?: number;
  payoutHbar?: number;
  pnlHbar?: number;
}

export interface Score {
  /** (forecast − outcome)^2. Lower is better. */
  brier: number;
  /**
   * Closing line value. Exact definition is still open: pin it before
   * scores are written to HCS. Sign convention should reward forecasts
   * that were on the profitable side of the close.
   */
  closingLineValue: number;
  /** 1 if YES resolved true, 0 otherwise. */
  outcome: 0 | 1;
  officialValue: number;
  closingPrice: number;
}
