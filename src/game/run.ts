import { createInterface } from "node:readline/promises";
import { MARKET_WEIGHT, NOVEMBER_2026_CPI, RUN_GATE } from "../contracts/november2026Cpi.js";
import { loadConfig } from "../config.js";
import { fetchHistory } from "../data/bls.js";
import { fetchLeadingIndicators } from "../data/indicators.js";
import { fetchConsensusPrice } from "../data/markets.js";
import { quarterKellySize } from "../gate/sizing.js";
import { decideTrade } from "../gate/tradeGate.js";
import { windowStatus } from "../gate/timing.js";
import { sha256 } from "../hash.js";
import { appendHcsLog } from "../hedera/hcs.js";
import {
  executeTrade,
  hbarToTinybars,
  parimutuelFillPrice,
  readMarket,
  tinybarsToHbar,
  type MarketState,
} from "../hedera/trade.js";
import { asProbability, parseJsonObject } from "../json.js";
import { completeChat } from "../near/client.js";
import { eventFor } from "../parser/resolution.js";
import { computePrior } from "../prior/prior.js";
import type { ConsensusPrice, LeadingIndicators, Prior } from "../types.js";
import { loadAgentAccounts, type AgentAccount } from "./agents.js";
import { NOVEMBER_2026_CPI_NO_SLUGS, fetchBuckets, proposeOrder } from "./polymarket.js";

/**
 * Agent game on the Hedera prediction market.
 *
 *   npm run game [-- --rounds 5]
 *
 * Each round every agent forecasts in parallel, then bets in turn (the order
 * rotates) against the live pool, so each bet moves the price the next agent sees.
 * Every bet is committed to HCS before it is sent, and the fill is logged after.
 * After the last round the swarm's stake-weighted forecast is compared with
 * Polymarket. If the edge clears the gate, a Polymarket order is proposed and
 * waits for a human yes. No real-money order is placed by this program.
 */

/** Per-agent guardrails. */
const GAME_LIMITS = {
  /** Most an agent stakes in one game. */
  budgetHbar: 8,
  /** HBAR an agent always keeps for fees; it never bets below this balance. */
  reserveHbar: 1,
  maxBetHbar: 1,
  minBetHbar: 0.1,
  /** Minimum |forecast − pool price| before an agent bets. */
  minEdge: 0.03,
  /** Quarter Kelly (capped at 2%) is applied to this notional bankroll, so one bet is at most 1 HBAR. */
  kellyBankrollHbar: 50,
} as const;

/** Polymarket proposal sizing: quarter Kelly on this bankroll, capped. */
const POLYMARKET_BANKROLL_USDC = 100;
const POLYMARKET_MAX_USDC = 5;

interface AgentState {
  agent: AgentAccount;
  spentHbar: number;
  yesTinybars: bigint;
  noTinybars: bigint;
  lastProbability?: number;
  lastReasoning?: string;
}

interface BetRecord {
  round: number;
  agent: string;
  probability: number;
  side?: "yes" | "no";
  stakeHbar?: number;
  poolPrice: number;
}

/** Agent balance from the mirror node (free; lags consensus by a few seconds). */
async function accountBalanceHbar(accountId: string): Promise<number> {
  const response = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${accountId}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Mirror ${response.status} for ${accountId}`);
  const body = (await response.json()) as { balance?: { balance?: number } };
  return (body.balance?.balance ?? 0) / 1e8;
}

function flag(name: string, fallback: number): number {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = Number(process.argv[index + 1]);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`--${name} needs a positive integer`);
  return value;
}

function pct(probability: number): string {
  return `${(probability * 100).toFixed(1)}%`;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function agentPrompt(
  state: AgentState,
  round: number,
  consensus: ConsensusPrice,
  prior: Prior,
  indicators: LeadingIndicators,
  market: MarketState,
  history: BetRecord[],
): string {
  const rule = NOVEMBER_2026_CPI;
  const quotes = consensus.quotes.map((quote) => `${quote.venue} ${quote.price.toFixed(3)}`).join(", ");
  const recent = history
    .filter((bet) => bet.round === round - 1)
    .map((bet) =>
      bet.side
        ? `${bet.agent} said ${bet.probability.toFixed(3)} and bought ${bet.side.toUpperCase()} for ${bet.stakeHbar} HBAR`
        : `${bet.agent} said ${bet.probability.toFixed(3)} and held`,
    );
  return [
    `You are ${state.agent.name}, one of four agents trading a prediction market on Hedera against each other.`,
    state.agent.lens,
    'Reply with JSON only: {"probability": <your probability of YES, between 0.02 and 0.98>, "reasoning": "<under 60 words>"}',
    `Question: ${rule.question}`,
    `Resolution: ${rule.rawRule} Only the first BLS print counts.`,
    `Release: ${rule.releaseAt}`,
    `Outside markets (price of YES): ${quotes}; average ${consensus.price.toFixed(3)}`,
    `BLS base rate of YES (24-month half-life, 2020 excluded): ${prior.baseRate.toFixed(3)}. Treat this as a fact.`,
    indicators.cpiNowcast === undefined
      ? "Cleveland Fed CPI nowcast: unavailable"
      : `Cleveland Fed CPI nowcast, month-over-month percent: ${indicators.cpiNowcast}`,
    `Round ${round}. Our pool's YES price is ${market.yesPrice.toFixed(3)} (YES ${tinybarsToHbar(market.yesPool)} HBAR, NO ${tinybarsToHbar(market.noPool)} HBAR).`,
    recent.length > 0 ? `Last round: ${recent.join("; ")}.` : "This is the first round.",
    state.lastProbability !== undefined ? `Your last forecast was ${state.lastProbability.toFixed(3)}.` : "",
    "You bet only when your probability differs from the pool price; the program sizes the bet.",
  ]
    .filter(Boolean)
    .join("\n");
}

async function askAgent(state: AgentState, prompt: string): Promise<{ probability: number; reasoning: string }> {
  const call = async () => {
    const chat = await completeChat({
      model: state.agent.model,
      messages: [{ role: "user", content: prompt }],
      attested: false,
    });
    const parsed = parseJsonObject(chat.content);
    const probability = Math.min(0.98, Math.max(0.02, asProbability(parsed.probability)));
    return { probability, reasoning: typeof parsed.reasoning === "string" ? parsed.reasoning : "" };
  };
  try {
    return await call();
  } catch {
    return await call();
  }
}

/** Side and stake for one agent against the live pool, or undefined to hold. */
function sizeBet(
  state: AgentState,
  probability: number,
  market: MarketState,
  balanceHbar: number,
): { side: "yes" | "no"; stakeHbar: number; edge: number } | { hold: string; edge: number } {
  const edge = probability - market.yesPrice;
  if (Math.abs(edge) <= GAME_LIMITS.minEdge) return { hold: "edge below 3 points", edge };
  const side = edge > 0 ? "yes" : "no";
  const budget = Math.min(GAME_LIMITS.budgetHbar - state.spentHbar, balanceHbar - GAME_LIMITS.reserveHbar);
  if (budget < GAME_LIMITS.minBetHbar) return { hold: `out of bankroll (${balanceHbar.toFixed(2)} HBAR left)`, edge };
  const bankroll = GAME_LIMITS.kellyBankrollHbar;
  let stake = Math.min(GAME_LIMITS.maxBetHbar, budget, quarterKellySize(probability, market.yesPrice, side) * bankroll);
  // Re-size on the price this stake would actually get.
  const fillYes =
    side === "yes"
      ? parimutuelFillPrice(market.yesPool, market.noPool, "yes", hbarToTinybars(stake))
      : 1 - parimutuelFillPrice(market.yesPool, market.noPool, "no", hbarToTinybars(stake));
  if ((side === "yes" && fillYes >= probability) || (side === "no" && fillYes <= probability)) {
    return { hold: "price impact eats the edge", edge };
  }
  stake = Math.min(stake, quarterKellySize(probability, fillYes, side) * bankroll);
  stake = Math.floor(stake * 100) / 100;
  if (stake < GAME_LIMITS.minBetHbar) return { hold: "bet would be under 0.1 HBAR", edge };
  return { side, stakeHbar: stake, edge };
}

async function main(): Promise<void> {
  const rounds = flag("rounds", 5);
  const config = loadConfig();
  if (!config.hcsTopicId || !config.marketContractId || !config.marketId || !config.nearAiApiKey) {
    throw new Error("HCS_TOPIC_ID, MARKET_CONTRACT_ID, MARKET_ID and NEAR_AI_API_KEY are required");
  }
  const agents = loadAgentAccounts();
  const rule = NOVEMBER_2026_CPI;
  const releaseAt = new Date(rule.releaseAt);
  const status = windowStatus(new Date(), releaseAt);
  if (status === "too_late" || status === "hard_stop" || status === "released") {
    throw new Error(`No new bets within 2 hours of the release (window: ${status})`);
  }

  const game = `g${Date.now().toString(36)}`;
  const forecastId = `${rule.series}:${rule.referenceMonth}:${rule.kalshiTicker}`;
  console.log(`Game ${game}: ${agents.length} agents, ${rounds} rounds on ${config.marketContractId}#${config.marketId}`);
  console.log(`  ${rule.question}`);

  const [history, indicators] = await Promise.all([fetchHistory(rule), fetchLeadingIndicators(rule)]);
  let consensus = await fetchConsensusPrice(rule);
  const prior = computePrior(rule, {
    marketPrice: consensus.price,
    history,
    marketWeight: MARKET_WEIGHT,
    event: eventFor(rule),
  });
  console.log(`  Outside markets ${pct(consensus.price)}, base rate ${pct(prior.baseRate)}, nowcast ${indicators.cpiNowcast ?? "n/a"}`);

  const states: AgentState[] = agents.map((agent) => ({ agent, spentHbar: 0, yesTinybars: 0n, noTinybars: 0n }));
  const bets: BetRecord[] = [];

  for (let round = 1; round <= rounds; round += 1) {
    try {
      consensus = await fetchConsensusPrice(rule);
    } catch (error) {
      console.warn(`  outside prices unavailable this round, reusing last: ${(error as Error).message}`);
    }
    const opening = await readMarket(config);
    console.log("");
    console.log(`Round ${round}: pool YES ${pct(opening.yesPrice)} (${tinybarsToHbar(opening.yesPool)} / ${tinybarsToHbar(opening.noPool)} HBAR), outside ${pct(consensus.price)}`);

    const forecasts = await Promise.allSettled(
      states.map((state) => askAgent(state, agentPrompt(state, round, consensus, prior, indicators, opening, bets))),
    );

    // Rotate who bets first so no agent always gets the best price.
    const order = states.map((_, i) => (i + round - 1) % states.length);
    for (const i of order) {
      const state = states[i]!;
      const forecast = forecasts[i]!;
      if (forecast.status === "rejected") {
        console.log(`  ${state.agent.name.padEnd(10)} sat out: ${(forecast.reason as Error).message.slice(0, 80)}`);
        continue;
      }
      const { probability, reasoning } = forecast.value;
      state.lastProbability = probability;
      state.lastReasoning = reasoning;
      const [market, balanceHbar] = await Promise.all([readMarket(config), accountBalanceHbar(state.agent.accountId)]);
      const sized = sizeBet(state, probability, market, balanceHbar);

      const base = {
        forecastId,
        game,
        round,
        agent: `${state.agent.name}@${state.agent.accountId}`,
        market: `${market.contractId}#${market.marketId}`,
        probability: round6(probability),
        venuePrice: round6(market.yesPrice),
        marketPrice: round6(consensus.price),
        edge: round6(sized.edge),
        modelId: state.agent.model,
        reasoningHash: sha256(reasoning),
      };

      if ("hold" in sized) {
        await appendHcsLog({ ...base, kind: "pass", committedAt: new Date().toISOString(), action: "pass", note: sized.hold });
        bets.push({ round, agent: state.agent.name, probability, poolPrice: market.yesPrice });
        console.log(`  ${state.agent.name.padEnd(10)} ${pct(probability).padStart(6)}  holds (${sized.hold})`);
        continue;
      }

      // Commit the bet to HCS first, then trade, then log the fill citing the commit.
      const commit = await appendHcsLog({
        ...base,
        kind: "bet",
        committedAt: new Date().toISOString(),
        action: "trade",
        side: sized.side,
        stakeHbar: sized.stakeHbar,
      });
      try {
        const fill = await executeTrade(
          "parimutuel",
          { side: sized.side, stakeTinybars: hbarToTinybars(sized.stakeHbar) },
          { accountId: state.agent.accountId, privateKey: state.agent.privateKey },
        );
        state.spentHbar += sized.stakeHbar;
        if (sized.side === "yes") state.yesTinybars += fill.stakeTinybars;
        else state.noTinybars += fill.stakeTinybars;
        await appendHcsLog({
          ...base,
          kind: "trade",
          committedAt: new Date().toISOString(),
          action: "trade",
          side: fill.side,
          stakeHbar: sized.stakeHbar,
          fillPrice: round6(fill.fillPrice),
          txId: fill.transactionId,
          forecastSeq: commit.sequenceNumber,
        });
        bets.push({ round, agent: state.agent.name, probability, side: sized.side, stakeHbar: sized.stakeHbar, poolPrice: market.yesPrice });
        console.log(
          `  ${state.agent.name.padEnd(10)} ${pct(probability).padStart(6)}  buys ${sized.side.toUpperCase()} ${sized.stakeHbar} HBAR at ${pct(fill.fillPrice)} -> pool ${pct(fill.yesPriceAfter)}  (HCS #${commit.sequenceNumber}, ${fill.transactionId})`,
        );
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await appendHcsLog({ ...base, kind: "pass", committedAt: new Date().toISOString(), action: "pass", forecastSeq: commit.sequenceNumber, note: `trade failed: ${reason}`.slice(0, 200) });
        console.log(`  ${state.agent.name.padEnd(10)} trade failed: ${reason.slice(0, 120)}`);
      }
    }
  }

  // Swarm decision: stake-weighted forecast, 1 HBAR floor so agents that held still count.
  const final = await readMarket(config);
  const voters = states.filter((state) => state.lastProbability !== undefined);
  if (voters.length < 3) throw new Error(`Only ${voters.length} agents forecast in the last round; need 3`);
  const weights = voters.map((state) => 1 + state.spentHbar);
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  const swarm = voters.reduce((sum, state, i) => sum + (state.lastProbability ?? 0) * weights[i]!, 0) / totalWeight;
  const probabilities = voters.map((state) => state.lastProbability ?? 0);
  const disagreement = Math.max(...probabilities) - Math.min(...probabilities);

  const buckets = await fetchBuckets(rule);
  const polyQuote = consensus.quotes.find((quote) => quote.venue === "polymarket");
  if (!polyQuote) throw new Error("No Polymarket quote");
  const decision = decideTrade(swarm, { ...RUN_GATE, price: polyQuote.price, disagreement });

  console.log("");
  console.log(`Swarm forecast ${pct(swarm)} (stake-weighted), spread ${(disagreement * 100).toFixed(1)} pts, pool ${pct(final.yesPrice)}`);
  console.log(`Polymarket YES ${pct(polyQuote.price)}: edge ${(decision.edge * 100).toFixed(1)} pts, gate ${(decision.gate * 100).toFixed(1)} pts`);

  let orderText: string | undefined;
  let proposal: ReturnType<typeof proposeOrder> | undefined;
  if (decision.action === "trade" && decision.side) {
    const side = decision.side;
    const sideProbability = side === "yes" ? swarm : 1 - swarm;
    const sidePrice = side === "yes" ? polyQuote.price : 1 - polyQuote.price;
    const fraction = quarterKellySize(sideProbability, sidePrice, "yes");
    const usdc = Math.min(POLYMARKET_MAX_USDC, Math.max(1, Math.round(fraction * POLYMARKET_BANKROLL_USDC * 100) / 100));
    proposal = proposeOrder(side, buckets, rule.polymarketYesSlugs, NOVEMBER_2026_CPI_NO_SLUGS, usdc);
    orderText = `${side.toUpperCase()} ${usdc} USDC over ${proposal.legs.length} buckets at ${proposal.sidePrice.toFixed(3)}`;
  }

  const decisionReceipt = await appendHcsLog({
    kind: "decision",
    forecastId,
    game,
    committedAt: new Date().toISOString(),
    market: `${final.contractId}#${final.marketId}`,
    swarmProbability: round6(swarm),
    probability: round6(swarm),
    marketPrice: round6(polyQuote.price),
    venuePrice: round6(final.yesPrice),
    edge: round6(decision.edge),
    gate: round6(decision.gate),
    action: decision.action,
    side: decision.side,
    order: orderText,
    note: decision.action === "trade" ? "Polymarket order proposed; needs human approval" : decision.reason,
  });
  console.log(`Decision ${decision.action} written to HCS #${decisionReceipt.sequenceNumber}`);

  if (proposal && orderText) {
    console.log("");
    console.log(`Proposed Polymarket order (${rule.polymarketEventSlug}): ${orderText}`);
    for (const leg of proposal.legs) {
      console.log(`  buy YES ${leg.slug}  ${leg.usdc} USDC at ~${leg.price.toFixed(3)}`);
    }
    let approved = false;
    if (process.stdin.isTTY) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      approved = (await rl.question("Approve this Polymarket order? (yes/no) ")).trim().toLowerCase() === "yes";
      rl.close();
    } else {
      console.log("No terminal attached; treating the order as not approved.");
    }
    const placed = false;
    const note = !approved
      ? "declined by human"
      : "approved; not placed: no Polymarket wallet is configured, so this run places no real-money order";
    await appendHcsLog({
      kind: "polymarket",
      forecastId,
      game,
      committedAt: new Date().toISOString(),
      action: approved && placed ? "trade" : "pass",
      side: proposal.side,
      order: orderText,
      forecastSeq: decisionReceipt.sequenceNumber,
      note,
    });
    console.log(`Polymarket: ${note}`);
  }

  console.log("");
  console.log("Positions (payout depends on the Dec 10 BLS first print):");
  const pot = final.yesPool + final.noPool;
  for (const state of states) {
    const ifYes = final.yesPool > 0n ? tinybarsToHbar((state.yesTinybars * pot) / final.yesPool) : 0;
    const ifNo = final.noPool > 0n ? tinybarsToHbar((state.noTinybars * pot) / final.noPool) : 0;
    console.log(
      `  ${state.agent.name.padEnd(10)} ${state.agent.accountId}  last ${state.lastProbability !== undefined ? pct(state.lastProbability) : "n/a"}  YES ${tinybarsToHbar(state.yesTinybars)} / NO ${tinybarsToHbar(state.noTinybars)} HBAR  -> ${ifYes.toFixed(2)} if YES, ${ifNo.toFixed(2)} if NO`,
    );
  }
  console.log(`Log: npm run log   HashScan: https://hashscan.io/testnet/topic/${config.hcsTopicId}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
