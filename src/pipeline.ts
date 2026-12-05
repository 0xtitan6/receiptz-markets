import { attestForecast } from "./commit/committer.js";
import { loadConfig, missingConfig } from "./config.js";
import { fetchHistory } from "./data/bls.js";
import { fetchLeadingIndicators } from "./data/indicators.js";
import { fetchConsensusPrice } from "./data/markets.js";
import { decideTrade } from "./gate/tradeGate.js";
import { canOpenTrade } from "./gate/timing.js";
import { appendHcsLog } from "./hedera/hcs.js";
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
}

export interface PreReleaseResult {
  rule: Resolution;
  consensus: ConsensusPrice;
  prior: Prior;
  jury: JuryResult;
  probability: number;
  attestation: Attestation;
  decision: TradeDecision;
  receipt: HcsReceipt;
}

/**
 * One pre-release pass.
 *
 * The forecast is committed whenever the release is still in the future.
 * The 48-hour-to-2-hour window only blocks trading. This run never sends an order:
 * a pass is logged even when the edge clears the gate, because the venue is not wired.
 */
export async function runPreRelease(input: PipelineInput): Promise<PreReleaseResult> {
  const missing = missingConfig(loadConfig());
  if (missing.length > 0) {
    const hint = missing.includes("HCS_TOPIC_ID") ? " Run npm run create-topic first." : "";
    throw new Error(`Missing env: ${missing.join(", ")}.${hint}`);
  }

  const rule = parseResolution(input.rawRule);
  const releaseAt = new Date(rule.releaseAt);
  const now = input.now ?? new Date();
  if (releaseAt.getTime() <= now.getTime()) {
    throw new Error(`Release ${rule.releaseAt} is already in the past`);
  }

  console.log("Fetching Kalshi, Polymarket, BLS history, and the Cleveland Fed nowcast...");
  const [consensus, history, indicators] = await Promise.all([
    fetchConsensusPrice(rule),
    fetchHistory(rule),
    fetchLeadingIndicators(rule),
  ]);
  const prior = computePrior(rule, {
    marketPrice: consensus.price,
    history,
    marketWeight: input.marketWeight,
    event: eventFor(rule),
  });
  console.log(
    `Prior ${(prior.probability * 100).toFixed(1)}%  market ${(prior.marketPrice * 100).toFixed(1)}%  base rate ${(prior.baseRate * 100).toFixed(1)}%`,
  );

  console.log("Asking the jury...");
  const votes = await collectVotes({ rule, prior, indicators });
  const jury = combineJury(prior, votes);
  for (const vote of jury.votes) {
    const cap = vote.capped ? " capped" : "";
    console.log(`  ${vote.model} ${vote.appliedDeltaLogOdds.toFixed(3)}${cap}`);
  }
  console.log(
    `Jury ${(jury.probability * 100).toFixed(1)}%  disagreement ${(jury.disagreement * 100).toFixed(1)} points`,
  );

  const forecastId = `${rule.series}:${rule.referenceMonth}:${rule.kalshiTicker}`;
  console.log("Committing the forecast with glm-5.3-flash...");
  const committed = await attestForecast({ id: forecastId, rule, prior, jury });
  console.log(
    `Committed ${(committed.probability * 100).toFixed(1)}%  (jury ${(jury.probability * 100).toFixed(1)}%)`,
  );

  const priced = decideTrade(committed.probability, {
    ...input.gate,
    price: consensus.price,
    disagreement: jury.disagreement,
  });
  const decision = applyRunLimits(priced, now, releaseAt);
  console.log(`Decision ${decision.action}: ${decision.reason}`);

  console.log("Writing the HCS log...");
  const receipt = await appendHcsLog(logMessage(forecastId, committed, decision));
  console.log(`HCS ${receipt.transactionId} at ${receipt.consensusTimestamp}`);

  return {
    rule,
    consensus,
    prior,
    jury,
    probability: committed.probability,
    attestation: committed.attestation,
    decision,
    receipt,
  };
}

function applyRunLimits(decision: TradeDecision, now: Date, releaseAt: Date): TradeDecision {
  if (!canOpenTrade(now, releaseAt)) {
    return {
      ...decision,
      action: "pass",
      side: undefined,
      size: undefined,
      reason: "outside the trade window",
    };
  }
  if (decision.action === "trade") {
    return {
      ...decision,
      action: "pass",
      reason: "edge clears the gate; trade venue is not wired",
    };
  }
  return decision;
}

function logMessage(
  forecastId: string,
  committed: { probability: number; attestation: Attestation },
  decision: TradeDecision,
): HcsLogMessage {
  return {
    kind: decision.action === "trade" ? "trade" : "pass",
    forecastId,
    committedAt: new Date().toISOString(),
    probability: committed.probability,
    modelId: committed.attestation.modelId,
    requestHash: committed.attestation.requestHash,
    responseHash: committed.attestation.responseHash,
    signature: committed.attestation.signature,
    action: decision.action,
    edge: decision.edge,
    gate: decision.gate,
    note: decision.reason,
  };
}

/** Post-release. Brier is ready. Closing line value is not. */
export function scoreReleasedForecast(forecast: number, outcome: 0 | 1): number {
  return brierScore(forecast, outcome);
}
