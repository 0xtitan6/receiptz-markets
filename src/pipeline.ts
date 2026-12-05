import { attestForecast } from "./commit/committer.js";
import { fetchHistory } from "./data/bls.js";
import { fetchLeadingIndicators } from "./data/indicators.js";
import { fetchConsensusPrice } from "./data/markets.js";
import { canOpenTrade } from "./gate/timing.js";
import { decideTrade } from "./gate/tradeGate.js";
import { quarterKellySize } from "./gate/sizing.js";
import { appendHcsLog } from "./hedera/hcs.js";
import { executeTrade } from "./hedera/trade.js";
import { collectVotes, combineJury } from "./jury/jury.js";
import { parseResolution } from "./parser/resolution.js";
import { computePrior } from "./prior/prior.js";
import { brierScore } from "./scoring/scorer.js";
import type { GateInputs, HcsLogMessage, TradeDecision, TradeVenue } from "./types.js";

export interface PipelineInput {
  rawRule: string;
  /** Passed through once a base-rate sample exists. See prior/prior.ts. */
  marketWeight: number;
  gate: Omit<GateInputs, "price" | "disagreement">;
  venue: TradeVenue;
  now?: Date;
}

/**
 * One pre-release pass.
 *
 * Order is the product: parse, prior, jury, attested commit, gate, then
 * an HCS log of whichever decision came out. A pass is logged too.
 * Scoring runs later, after the first print, and is not part of this pass.
 */
export async function runPreRelease(input: PipelineInput): Promise<TradeDecision> {
  const rule = parseResolution(input.rawRule);
  const releaseAt = new Date(rule.releaseAt);
  const now = input.now ?? new Date();
  if (!canOpenTrade(now, releaseAt)) {
    const decision: TradeDecision = {
      action: "pass",
      edge: 0,
      gate: 0,
      reason: "outside the trade window",
    };
    await logDecision(rule.releaseAt, decision);
    return decision;
  }

  const [consensus, history, indicators] = await Promise.all([
    fetchConsensusPrice(rule),
    fetchHistory(rule.series),
    fetchLeadingIndicators(rule.series),
  ]);

  const prior = computePrior(rule, {
    marketPrice: consensus.price,
    history,
    marketWeight: input.marketWeight,
    event: () => {
      throw new Error("event predicate comes from the resolution parser");
    },
  });

  const votes = await collectVotes({ rule, prior, indicators });
  const jury = combineJury(prior, votes);
  const committed = await attestForecast({
    id: `${rule.series}:${rule.releaseAt}`,
    rule,
    prior,
    jury,
  });

  const decision = decideTrade(committed.probability, {
    ...input.gate,
    price: consensus.price,
    disagreement: jury.disagreement,
  });

  if (decision.action === "trade" && decision.side) {
    // Preview only. Quarter Kelly has to be recomputed on the actual fill, not this quote.
    decision.size = quarterKellySize(committed.probability, consensus.price, decision.side);
    await appendHcsLog(forecastMessage(committed, decision));
    await executeTrade(input.venue, decision);
    return decision;
  }

  await appendHcsLog(forecastMessage(committed, decision));
  return decision;
}

function forecastMessage(
  committed: { probability: number; attestation: { modelId: string; requestHash: string; responseHash: string } },
  decision: TradeDecision,
): HcsLogMessage {
  return {
    kind: decision.action === "trade" ? "trade" : "pass",
    forecastId: "pending",
    committedAt: new Date().toISOString(),
    probability: committed.probability,
    modelId: committed.attestation.modelId,
    requestHash: committed.attestation.requestHash,
    responseHash: committed.attestation.responseHash,
    action: decision.action,
    edge: decision.edge,
    gate: decision.gate,
  };
}

async function logDecision(releaseAt: string, decision: TradeDecision): Promise<void> {
  await appendHcsLog({
    kind: "pass",
    forecastId: releaseAt,
    committedAt: new Date().toISOString(),
    action: "pass",
    edge: decision.edge,
    gate: decision.gate,
  });
}

/** Post-release. Hash the official number, then score. Brier is ready; CLV is not. */
export function scoreReleasedForecast(forecast: number, outcome: 0 | 1): number {
  return brierScore(forecast, outcome);
}
