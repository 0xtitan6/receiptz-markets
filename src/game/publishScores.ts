import { sha256 } from "../hash.js";
import { appendHcsLog } from "../hedera/hcs.js";
import type { TopicEntry } from "../hedera/mirror.js";
import type { MarketScore } from "./scoring.js";

/** True if a release message for this market is already on HCS, so scores are never written twice. */
export function alreadyScored(topic: TopicEntry[], market: string): boolean {
  return topic.some((entry) => entry.message?.kind === "release" && entry.message.market === market);
}

/** Print the scoreboard. */
export function printScores(score: MarketScore): void {
  console.log(`Scores for ${score.market} (${score.forecastId}), outcome ${score.outcome.toUpperCase()}`);
  console.log("  Brier: 0 is perfect, 0.25 is always saying 50%. Benchmark = the outside price at the same moments.");
  for (const a of score.agents) {
    const beat = Number.isFinite(a.benchmarkBrier) ? (a.meanBrier < a.benchmarkBrier ? "beat" : "lost to") : "no";
    console.log(
      `  ${a.agent.padEnd(24)} S${a.season ?? "?"}  ${String(a.forecasts).padStart(2)} forecasts  Brier ${a.meanBrier.toFixed(4)} (${beat} benchmark ${Number.isFinite(a.benchmarkBrier) ? a.benchmarkBrier.toFixed(4) : "n/a"})  ` +
        `staked ${(a.yesHbar + a.noHbar).toFixed(2)}  payout ${a.payoutHbar.toFixed(2)}  fees ${a.feesHbar.toFixed(2)}  P&L ${a.pnlHbar >= 0 ? "+" : ""}${a.pnlHbar.toFixed(2)} HBAR`,
    );
  }
  if (score.swarm) {
    console.log(`  Swarm: ${score.swarm.decisions} decision(s), Brier ${score.swarm.meanBrier.toFixed(4)}, last ${score.swarm.lastProbability}`);
  }
}

/**
 * Write the result to HCS: one `release` message with the official first print (and its hash),
 * then one `score` message per agent and one for the swarm, each citing the release message.
 */
export async function publishScores(score: MarketScore, officialValue: number, note?: string): Promise<number> {
  const committedAt = () => new Date().toISOString();
  const release = await appendHcsLog({
    kind: "release",
    forecastId: score.forecastId,
    committedAt: committedAt(),
    market: score.market,
    outcome: score.outcome,
    officialValue,
    releaseHash: sha256(String(officialValue)),
    note,
  });
  for (const a of score.agents) {
    await appendHcsLog({
      kind: "score",
      forecastId: score.forecastId,
      committedAt: committedAt(),
      market: score.market,
      outcome: score.outcome,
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
      forecastSeq: release.sequenceNumber,
    });
  }
  if (score.swarm) {
    await appendHcsLog({
      kind: "score",
      forecastId: score.forecastId,
      committedAt: committedAt(),
      market: score.market,
      outcome: score.outcome,
      agent: "swarm",
      forecasts: score.swarm.decisions,
      brier: score.swarm.meanBrier,
      swarmProbability: score.swarm.lastProbability,
      forecastSeq: release.sequenceNumber,
    });
  }
  return release.sequenceNumber;
}
