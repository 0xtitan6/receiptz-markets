import type { TopicEntry } from "../hedera/mirror.js";
import { brierScore } from "../scoring/scorer.js";

/**
 * Scores for one resolved market, computed only from public data: the agents' own HCS messages
 * (every forecast, fill and fee) and the market's final pools on the contract. Anyone can rerun
 * this from the topic and get the same numbers that resolve-market writes back to HCS.
 */
export interface AgentScore {
  /** "Name@0.0.x", as on HCS. */
  agent: string;
  season?: number;
  /** Forecasts on this market, one per game round (a failed trade's bet + pass counts once). */
  forecasts: number;
  /** Mean Brier score over those forecasts. 0 is perfect; always saying 50% scores 0.25. */
  meanBrier: number;
  lastProbability: number;
  lastBrier: number;
  /** Mean Brier of the outside price (Kalshi/Polymarket) at the same moments: the bar to beat. */
  benchmarkBrier: number;
  yesHbar: number;
  noHbar: number;
  payoutHbar: number;
  /** Forecast fees paid in rounds on this market. Gas is not included. */
  feesHbar: number;
  /** payout − stakes − fees. */
  pnlHbar: number;
}

export interface SwarmScore {
  decisions: number;
  meanBrier: number;
  lastProbability: number;
}

export interface MarketScore {
  market: string;
  forecastId: string;
  outcome: "yes" | "no";
  /** Agents ranked by mean Brier, best first. */
  agents: AgentScore[];
  swarm?: SwarmScore;
}

const round4 = (value: number) => Math.round(value * 1e4) / 1e4;

/** Parimutuel payout: winners split the whole pot in proportion to their stake on the winning side. */
export function parimutuelPayout(stake: bigint, outcome: "yes" | "no", pools: { yes: bigint; no: bigint }): bigint {
  const winning = outcome === "yes" ? pools.yes : pools.no;
  if (stake === 0n || winning === 0n) return 0n;
  return (stake * (pools.yes + pools.no)) / winning;
}

export function scoreMarket(
  topic: TopicEntry[],
  market: string,
  outcome: "yes" | "no",
  pools: { yes: bigint; no: bigint },
): MarketScore {
  const truth = outcome === "yes" ? 1 : 0;
  const here = topic
    .filter((entry) => entry.message?.market === market)
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const forecastId = here.find((entry) => entry.message!.forecastId)?.message!.forecastId ?? "";

  const byAgent = new Map<string, TopicEntry[]>();
  for (const entry of here) {
    const agent = entry.message!.agent;
    if (agent) byAgent.set(agent, [...(byAgent.get(agent) ?? []), entry]);
  }

  const agents: AgentScore[] = [];
  for (const [agent, entries] of byAgent) {
    // One forecast per game round: a bet followed by its "trade failed" pass is the same forecast.
    const rounds = new Map<string, { probability: number; outside?: number; fee?: number }>();
    let yes = 0n;
    let no = 0n;
    let yesHbar = 0;
    let noHbar = 0;
    for (const entry of entries) {
      const m = entry.message!;
      const key = `${m.game}:${m.round}`;
      if ((m.kind === "bet" || m.kind === "pass") && typeof m.probability === "number") {
        rounds.set(key, { probability: m.probability, outside: m.marketPrice, fee: m.feeHbar });
      }
      if (m.kind === "trade" && m.stakeHbar !== undefined) {
        const tinybars = BigInt(Math.round(m.stakeHbar * 1e8));
        if (m.side === "yes") {
          yes += tinybars;
          yesHbar += m.stakeHbar;
        } else if (m.side === "no") {
          no += tinybars;
          noHbar += m.stakeHbar;
        }
      }
    }
    const forecasts = [...rounds.values()];
    if (forecasts.length === 0) continue;
    const briers = forecasts.map((f) => brierScore(f.probability, truth));
    const outside = forecasts.filter((f) => typeof f.outside === "number").map((f) => brierScore(f.outside!, truth));
    const last = forecasts.at(-1)!;
    const payout = parimutuelPayout(outcome === "yes" ? yes : no, outcome, pools);
    const payoutHbar = Number(payout) / 1e8;
    const feesHbar = forecasts.reduce((sum, f) => sum + (f.fee ?? 0), 0);
    agents.push({
      agent,
      season: entries.find((e) => e.message!.season !== undefined)?.message!.season,
      forecasts: forecasts.length,
      meanBrier: round4(briers.reduce((a, b) => a + b, 0) / briers.length),
      lastProbability: last.probability,
      lastBrier: round4(brierScore(last.probability, truth)),
      benchmarkBrier: outside.length ? round4(outside.reduce((a, b) => a + b, 0) / outside.length) : NaN,
      yesHbar: round4(yesHbar),
      noHbar: round4(noHbar),
      payoutHbar: round4(payoutHbar),
      feesHbar: round4(feesHbar),
      pnlHbar: round4(payoutHbar - yesHbar - noHbar - feesHbar),
    });
  }
  agents.sort((a, b) => a.meanBrier - b.meanBrier || a.agent.localeCompare(b.agent));

  const decisions = here.filter((entry) => entry.message!.kind === "decision" && typeof entry.message!.swarmProbability === "number");
  const swarmBriers = decisions.map((entry) => brierScore(entry.message!.swarmProbability!, truth));
  const swarm = decisions.length
    ? {
        decisions: decisions.length,
        meanBrier: round4(swarmBriers.reduce((a, b) => a + b, 0) / swarmBriers.length),
        lastProbability: decisions.at(-1)!.message!.swarmProbability!,
      }
    : undefined;

  return { market, forecastId, outcome, agents, swarm };
}
