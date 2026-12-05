import { BANKROLL_HBAR, MIN_STAKE_HBAR } from "./contracts/november2026Cpi.js";
import { attestForecast } from "./commit/committer.js";
import { loadConfig, missingConfig } from "./config.js";
import { fetchHistory } from "./data/bls.js";
import { fetchLeadingIndicators } from "./data/indicators.js";
import { fetchConsensusPrice } from "./data/markets.js";
import { quarterKellySize } from "./gate/sizing.js";
import { decideTrade } from "./gate/tradeGate.js";
import { canOpenTrade, windowStatus } from "./gate/timing.js";
import { appendHcsLog } from "./hedera/hcs.js";
import { demoTradeUsed } from "./hedera/mirror.js";
import {
  executeTrade,
  hbarToTinybars,
  parimutuelFillPrice,
  readMarket,
  tinybarsToHbar,
  type MarketState,
  type TradeFill,
} from "./hedera/trade.js";
import { collectVotes, combineJury } from "./jury/jury.js";
import { eventFor, parseResolution } from "./parser/resolution.js";
import { computePrior } from "./prior/prior.js";
import { brierScore } from "./scoring/scorer.js";
import type {
  Attestation,
  ConsensusPrice,
  GateInputs,
  HcsLogMessage,
  JuryResult,
  Prior,
  Resolution,
  TradeDecision,
  TradeVenue,
} from "./types.js";
import type { HcsReceipt } from "./hedera/hcs.js";

export interface PipelineInput {
  rawRule: string;
  marketWeight: number;
  gate: Omit<GateInputs, "price" | "disagreement">;
  venue: TradeVenue;
  now?: Date;
  /**
   * DEMO ONLY. Ignore the 48h-to-2h trade window for a single trade.
   * Every HCS message from the run carries demo: true. Refused if the topic
   * already holds a demo trade.
   */
  demo?: boolean;
}

export interface PreReleaseResult {
  rule: Resolution;
  consensus: ConsensusPrice;
  venue: MarketState;
  prior: Prior;
  jury: JuryResult;
  probability: number;
  attestation: Attestation;
  decision: TradeDecision;
  forecastReceipt: HcsReceipt;
  fill?: TradeFill;
  outcomeReceipt: HcsReceipt;
}

/**
 * One pre-release pass.
 *
 * 1. Prior from the market benchmark (Kalshi + Polymarket) and the BLS base rate.
 * 2. Jury adjusts in log-odds; the attested committer signs the final number.
 * 3. Gate the edge against the price on our Hedera parimutuel, then size it.
 * 4. Write a `forecast` message to HCS and wait for consensus.
 * 5. Only then buy on the parimutuel, and write a `trade` message citing the
 *    forecast's sequence number. A pass is written as a `pass` message.
 */
export async function runPreRelease(input: PipelineInput): Promise<PreReleaseResult> {
  const config = loadConfig();
  const missing = missingConfig(config);
  if (missing.length > 0) {
    const hint = missing.includes("HCS_TOPIC_ID")
      ? " Run npm run create-topic first."
      : missing.includes("MARKET_CONTRACT_ID") || missing.includes("MARKET_ID")
        ? " Run npm run deploy-market first."
        : "";
    throw new Error(`Missing env: ${missing.join(", ")}.${hint}`);
  }

  const rule = parseResolution(input.rawRule);
  const releaseAt = new Date(rule.releaseAt);
  const now = input.now ?? new Date();
  if (releaseAt.getTime() <= now.getTime()) {
    throw new Error(`Release ${rule.releaseAt} is already in the past`);
  }
  if (input.demo) {
    console.log("DEMO MODE: the trade window is bypassed for one trade. Messages are marked demo: true.");
  }

  console.log("Fetching Kalshi, Polymarket, BLS history, the Cleveland Fed nowcast, and the venue pools...");
  const [consensus, history, indicators, venue] = await Promise.all([
    fetchConsensusPrice(rule),
    fetchHistory(rule),
    fetchLeadingIndicators(rule),
    readMarket(config),
  ]);
  const prior = computePrior(rule, {
    marketPrice: consensus.price,
    history,
    marketWeight: input.marketWeight,
    event: eventFor(rule),
  });
  console.log(
    `Prior ${pct(prior.probability)}  market ${pct(prior.marketPrice)}  base rate ${pct(prior.baseRate)}`,
  );
  console.log(
    `Venue ${venue.contractId} market ${venue.marketId}: YES ${pct(venue.yesPrice)}  pools ${tinybarsToHbar(venue.yesPool)} / ${tinybarsToHbar(venue.noPool)} HBAR`,
  );

  console.log("Asking the jury...");
  const votes = await collectVotes({ rule, prior, indicators });
  const jury = combineJury(prior, votes);
  for (const vote of jury.votes) {
    const cap = vote.capped ? " capped" : "";
    console.log(`  ${vote.model} ${vote.appliedDeltaLogOdds.toFixed(3)}${cap}`);
  }
  console.log(`Jury ${pct(jury.probability)}  disagreement ${(jury.disagreement * 100).toFixed(1)} points`);

  const forecastId = `${rule.series}:${rule.referenceMonth}:${rule.kalshiTicker}`;
  console.log("Committing the forecast with glm-5.3-flash...");
  const committed = await attestForecast({ id: forecastId, rule, prior, jury });
  console.log(`Committed ${pct(committed.probability)}  (jury ${pct(jury.probability)})`);

  const priced = decideTrade(committed.probability, {
    ...input.gate,
    price: venue.yesPrice,
    disagreement: jury.disagreement,
  });
  const decision = await applyRunLimits(priced, {
    probability: committed.probability,
    venue,
    now,
    releaseAt,
    demo: input.demo === true,
    topicId: config.hcsTopicId,
  });
  console.log(`Decision ${decision.action}: ${decision.reason}`);

  const market = `${venue.contractId}#${venue.marketId}`;
  const base = {
    forecastId,
    market,
    marketPrice: round(consensus.price),
    venuePrice: round(venue.yesPrice),
    ...(input.demo ? { demo: true } : {}),
  };

  console.log("Writing the forecast to HCS...");
  const forecastReceipt = await appendHcsLog(forecastMessage(base, committed, decision));
  console.log(
    `HCS forecast #${forecastReceipt.sequenceNumber} ${forecastReceipt.transactionId} at ${forecastReceipt.consensusTimestamp}`,
  );

  let fill: TradeFill | undefined;
  let outcomeReceipt: HcsReceipt;
  if (decision.action === "trade" && decision.side && decision.stakeHbar) {
    console.log(`Buying ${decision.side.toUpperCase()} for ${decision.stakeHbar} HBAR on ${market}...`);
    try {
      fill = await executeTrade(input.venue, {
        side: decision.side,
        stakeTinybars: hbarToTinybars(decision.stakeHbar),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await appendHcsLog({
        ...base,
        kind: "pass",
        committedAt: new Date().toISOString(),
        action: "pass",
        forecastSeq: forecastReceipt.sequenceNumber,
        note: `trade failed: ${reason}`.slice(0, 200),
      });
      throw error;
    }
    console.log(`Filled ${fill.transactionId} at ${pct(fill.fillPrice)}; venue YES now ${pct(fill.yesPriceAfter)}`);
    outcomeReceipt = await appendHcsLog({
      ...base,
      kind: "trade",
      committedAt: new Date().toISOString(),
      action: "trade",
      side: fill.side,
      stakeHbar: tinybarsToHbar(fill.stakeTinybars),
      fillPrice: round(fill.fillPrice),
      txId: fill.transactionId,
      forecastSeq: forecastReceipt.sequenceNumber,
    });
  } else {
    outcomeReceipt = await appendHcsLog({
      ...base,
      kind: "pass",
      committedAt: new Date().toISOString(),
      action: "pass",
      edge: round(decision.edge),
      gate: round(decision.gate),
      forecastSeq: forecastReceipt.sequenceNumber,
      note: decision.reason,
    });
  }
  console.log(`HCS ${fill ? "trade" : "pass"} #${outcomeReceipt.sequenceNumber} ${outcomeReceipt.transactionId}`);

  return {
    rule,
    consensus,
    venue,
    prior,
    jury,
    probability: committed.probability,
    attestation: committed.attestation,
    decision,
    forecastReceipt,
    fill,
    outcomeReceipt,
  };
}

interface RunLimits {
  probability: number;
  venue: MarketState;
  now: Date;
  releaseAt: Date;
  demo: boolean;
  topicId: string;
}

type SizedDecision = TradeDecision & { stakeHbar?: number };

function asPass(decision: TradeDecision, reason: string): SizedDecision {
  return { ...decision, action: "pass", side: undefined, size: undefined, reason };
}

/** Timing window (unless --demo), then quarter-Kelly sizing on the parimutuel fill price. */
async function applyRunLimits(decision: TradeDecision, limits: RunLimits): Promise<SizedDecision> {
  if (decision.action !== "trade" || !decision.side) return decision;

  if (!canOpenTrade(limits.now, limits.releaseAt)) {
    const status = windowStatus(limits.now, limits.releaseAt);
    // The demo bypass only covers "too_early". It never trades inside 2h of the release.
    if (!limits.demo || status !== "too_early") return asPass(decision, `outside the trade window (${status})`);
    if (await demoTradeUsed(limits.topicId)) {
      return asPass(decision, "outside the trade window; the one demo trade is already used");
    }
  }
  if (limits.venue.closeTime.getTime() <= limits.now.getTime()) return asPass(decision, "venue market is closed");

  const side = decision.side;
  const { yesPool, noPool, yesPrice } = limits.venue;
  // Size on the quote, then again on the fill price that stake would get.
  let fraction = quarterKellySize(limits.probability, yesPrice, side);
  let stake = round(fraction * BANKROLL_HBAR, 4);
  if (stake >= MIN_STAKE_HBAR) {
    const fillYes = side === "yes"
      ? parimutuelFillPrice(yesPool, noPool, "yes", hbarToTinybars(stake))
      : 1 - parimutuelFillPrice(yesPool, noPool, "no", hbarToTinybars(stake));
    fraction = fillYes > 0 && fillYes < 1 ? quarterKellySize(limits.probability, fillYes, side) : 0;
    stake = round(fraction * BANKROLL_HBAR, 4);
  }
  if (stake < MIN_STAKE_HBAR) {
    return asPass(decision, `stake ${stake} HBAR is below the ${MIN_STAKE_HBAR} HBAR minimum after price impact`);
  }
  const fillPrice = parimutuelFillPrice(yesPool, noPool, side, hbarToTinybars(stake));
  return {
    ...decision,
    size: fraction,
    stakeHbar: stake,
    fillPrice,
    reason: limits.demo && !canOpenTrade(limits.now, limits.releaseAt)
      ? `${decision.reason} (DEMO: trade window bypassed)`
      : decision.reason,
  };
}

function forecastMessage(
  base: Omit<HcsLogMessage, "kind" | "committedAt">,
  committed: { probability: number; attestation: Attestation },
  decision: SizedDecision,
): HcsLogMessage {
  return {
    ...base,
    kind: "forecast",
    committedAt: new Date().toISOString(),
    probability: round(committed.probability),
    modelId: committed.attestation.modelId,
    requestHash: committed.attestation.requestHash,
    responseHash: committed.attestation.responseHash,
    signature: committed.attestation.signature,
    signer: committed.attestation.signer,
    action: decision.action,
    side: decision.side,
    stakeHbar: decision.stakeHbar,
    edge: round(decision.edge),
    gate: round(decision.gate),
  };
}

function pct(probability: number): string {
  return `${(probability * 100).toFixed(1)}%`;
}

function round(value: number, digits = 6): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

/** Post-release. Brier is ready. Closing line value is not. */
export function scoreReleasedForecast(forecast: number, outcome: 0 | 1): number {
  return brierScore(forecast, outcome);
}
