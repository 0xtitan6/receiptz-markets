import { scoreMarket, type MarketScore } from "../game/scoring.js";
import { sha256 } from "../hash.js";
import { appendHcsLog } from "../hedera/hcs.js";
import type { TopicEntry } from "../hedera/mirror.js";
import type { Resolution } from "../types.js";
import { brierScore, resolvedYes } from "./scorer.js";
import { forecastsToScore, priorRelease, type PendingScore } from "./select.js";

/**
 * The one scoring path, used by `npm run score` and by `resolve-market`.
 *
 * On HCS, after a market resolves:
 * 1. one `release` message: the official first print, its hash and the outcome;
 * 2. one `score` message per committed forecast (agent bets and holds, swarm decisions,
 *    pipeline forecasts), each citing the message it scores, with its Brier score;
 * 3. one `standing` message per agent and one for the swarm: mean Brier on this market,
 *    the outside price's Brier at the same moments, stake, payout, fees and P&L.
 *
 * Everything comes from messages already on HCS plus the contract's final pools, so anyone can
 * recompute it. Each step is idempotent: a re-run writes only what is missing, and refuses if
 * HCS already records a different first print.
 */
export interface ScoreInputs {
  rule: Resolution;
  /** "0.0.x#n" */
  market: string;
  outcome: 0 | 1;
  /** The first print as typed; its sha256 is the release hash. */
  valueText: string;
  /** Final pools (current pools for a what-if before resolution). */
  pools: { yes: bigint; no: bigint };
  /** The whole topic, oldest first. */
  entries: TopicEntry[];
}

export interface ScorePlan {
  market: string;
  forecastId: string;
  outcome: 0 | 1;
  officialValue: number;
  releaseHash: string;
  /** Release message already on HCS for this market, if any. */
  existingRelease?: number;
  /** Forecasts that have no score message yet. */
  pending: PendingScore[];
  standings: MarketScore;
  /** Agents ("Name@0.0.x", or "swarm") that already have a standing message for this market on HCS. */
  standingsWritten: Set<string>;
}

export function planScores(input: ScoreInputs): ScorePlan {
  const officialValue = Number(input.valueText);
  if (input.valueText.trim() === "" || !Number.isFinite(officialValue)) throw new Error("--value must be a number");
  const printSaysYes = resolvedYes(input.rule, officialValue);
  if (printSaysYes !== (input.outcome === 1)) {
    throw new Error(`--value ${officialValue} resolves ${printSaysYes ? "YES" : "NO"} under this contract, not ${input.outcome === 1 ? "YES" : "NO"}`);
  }
  const releaseHash = sha256(input.valueText.trim());
  const existing = priorRelease(input.entries, input.market);
  if (existing?.message?.releaseHash && existing.message.releaseHash !== releaseHash) {
    throw new Error(`HCS #${existing.sequenceNumber} already records a different first print for ${input.market}`);
  }
  return {
    market: input.market,
    forecastId: `${input.rule.series}:${input.rule.referenceMonth}:${input.rule.kalshiTicker}`,
    outcome: input.outcome,
    officialValue,
    releaseHash,
    existingRelease: existing?.sequenceNumber,
    pending: forecastsToScore(input.entries, input.market),
    standings: scoreMarket(input.entries, input.market, input.outcome === 1 ? "yes" : "no", input.pools),
    standingsWritten: new Set(
      input.entries
        .filter((entry) => entry.message?.kind === "standing" && entry.message.market === input.market && entry.message.agent)
        .map((entry) => entry.message!.agent!),
    ),
  };
}

export function printPlan(plan: ScorePlan): void {
  const outcome = plan.outcome === 1 ? "YES" : "NO";
  console.log(`Market ${plan.market}  first print ${plan.officialValue} -> ${outcome}  (release hash ${plan.releaseHash.slice(0, 16)}...)`);
  const briers = plan.pending.map((item) => brierScore(item.message.probability ?? 0, plan.outcome));
  const mean = briers.length ? ` mean Brier ${(briers.reduce((a, b) => a + b, 0) / briers.length).toFixed(4)}` : "";
  console.log(`${plan.pending.length} forecast(s) to score${mean}`);
  for (const [i, item] of plan.pending.entries()) {
    console.log(`  #${item.sequenceNumber}  ${item.message.agent ?? item.message.kind}  ${item.message.probability}  Brier ${briers[i]!.toFixed(4)}`);
  }
  console.log("Standings (Brier 0 is perfect, 0.25 is always saying 50%; benchmark = the outside price at the same moments):");
  for (const a of plan.standings.agents) {
    const bench = Number.isFinite(a.benchmarkBrier) ? `${a.meanBrier < a.benchmarkBrier ? "beat" : "lost to"} benchmark ${a.benchmarkBrier.toFixed(4)}` : "no benchmark";
    console.log(
      `  ${a.agent.padEnd(24)} S${a.season ?? "?"}  ${String(a.forecasts).padStart(2)} forecasts  Brier ${a.meanBrier.toFixed(4)} (${bench})  ` +
        `staked ${(a.yesHbar + a.noHbar).toFixed(2)}  payout ${a.payoutHbar.toFixed(2)}  fees ${a.feesHbar.toFixed(2)}  P&L ${a.pnlHbar >= 0 ? "+" : ""}${a.pnlHbar.toFixed(2)} HBAR`,
    );
  }
  if (plan.standings.swarm) {
    const s = plan.standings.swarm;
    console.log(`  Swarm: ${s.decisions} decision(s), Brier ${s.meanBrier.toFixed(4)}, last ${s.lastProbability}`);
  }
}

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

/** Write whatever the plan says is missing: release, per-forecast scores, standings. */
export async function publishPlan(plan: ScorePlan): Promise<void> {
  const now = () => new Date().toISOString();
  let releaseSeq = plan.existingRelease;
  if (releaseSeq === undefined) {
    const receipt = await appendHcsLog({
      kind: "release",
      forecastId: plan.forecastId,
      committedAt: now(),
      market: plan.market,
      outcome: plan.outcome,
      officialValue: plan.officialValue,
      releaseHash: plan.releaseHash,
      note: "first print",
    });
    releaseSeq = receipt.sequenceNumber;
    console.log(`Release written to HCS #${releaseSeq}`);
  } else {
    console.log(`First print already on HCS #${releaseSeq}`);
  }

  for (const item of plan.pending) {
    const m = item.message;
    const probability = m.probability ?? 0;
    const receipt = await appendHcsLog({
      kind: "score",
      forecastId: m.forecastId || plan.forecastId,
      committedAt: now(),
      market: plan.market,
      probability,
      outcome: plan.outcome,
      officialValue: plan.officialValue,
      brier: round6(brierScore(probability, plan.outcome)),
      releaseHash: plan.releaseHash,
      forecastSeq: item.sequenceNumber,
      agent: m.agent,
      game: m.game,
      season: m.season,
      modelId: m.modelId,
    });
    console.log(`Score for #${item.sequenceNumber} written to HCS #${receipt.sequenceNumber}`);
  }

  let written = 0;
  for (const a of plan.standings.agents) {
    if (plan.standingsWritten.has(a.agent)) continue;
    await appendHcsLog({
      kind: "standing",
      forecastId: plan.forecastId,
      committedAt: now(),
      market: plan.market,
      outcome: plan.outcome,
      releaseHash: plan.releaseHash,
      forecastSeq: releaseSeq,
      season: a.season,
      agent: a.agent,
      forecasts: a.forecasts,
      brier: a.meanBrier,
      benchmarkBrier: Number.isFinite(a.benchmarkBrier) ? a.benchmarkBrier : undefined,
      probability: a.lastProbability,
      stakeHbar: Math.round((a.yesHbar + a.noHbar) * 1e4) / 1e4,
      payoutHbar: a.payoutHbar,
      feeHbar: a.feesHbar,
      pnlHbar: a.pnlHbar,
    });
    written += 1;
  }
  if (plan.standings.swarm && !plan.standingsWritten.has("swarm")) {
    await appendHcsLog({
      kind: "standing",
      forecastId: plan.forecastId,
      committedAt: now(),
      market: plan.market,
      outcome: plan.outcome,
      releaseHash: plan.releaseHash,
      forecastSeq: releaseSeq,
      agent: "swarm",
      forecasts: plan.standings.swarm.decisions,
      brier: plan.standings.swarm.meanBrier,
      swarmProbability: plan.standings.swarm.lastProbability,
    });
    written += 1;
  }
  console.log(written ? `${written} standing message(s) written` : "Standings already on HCS");
}
