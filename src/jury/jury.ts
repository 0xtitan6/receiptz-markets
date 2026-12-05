import { sha256 } from "../hash.js";
import { parseJsonObject } from "../json.js";
import { capLogOddsDelta, logOddsToProb, probToLogOdds } from "../logodds.js";
import { completeChat } from "../near/client.js";
import type { JuryResult, JuryVote, LeadingIndicators, Prior, Resolution } from "../types.js";

export interface JuryRequest {
  rule: Resolution;
  prior: Prior;
  indicators: LeadingIndicators;
}

/**
 * One model from each lab, on NEAR AI's Incognito tier (gateway signatures).
 * A TEE-only jury is rejected: the attested models share one operator.
 * These are the cheap current ids. Swap them in this list to change the jury.
 */
export const JURY_MODELS = [
  "anthropic/claude-haiku-5-5",
  "openai/gpt-5-nano",
  "google/gemini-2.5-flash-lite",
  "x-ai/grok-4.7",
] as const;

function juryPrompt(request: JuryRequest): string {
  const nowcast =
    request.indicators.cpiNowcast === undefined
      ? "Cleveland Fed CPI nowcast: unavailable"
      : `Cleveland Fed CPI nowcast, month-over-month percent: ${request.indicators.cpiNowcast}`;
  return [
    "You are one member of a forecasting jury.",
    'Reply with JSON only: {"delta_log_odds": <number>, "reasoning": "<under 60 words>"}',
    "delta_log_odds is your adjustment to the prior, in log-odds. It will be capped at about ±1.25.",
    `Question: ${request.rule.question}`,
    `Resolution: ${request.rule.rawRule}`,
    `Historical base rate of YES: ${request.prior.baseRate}. Treat this number as a fact.`,
    `Market price: ${request.prior.marketPrice}`,
    `Prior probability: ${request.prior.probability}`,
    nowcast,
  ].join("\n");
}

/**
 * Ask each lab for a capped log-odds adjustment to the prior.
 * The prompt states the base rate as a fact. It does not say "reason like a Bayesian".
 * Every time the cap binds, the vote records `capped: true`.
 */
export async function collectVotes(request: JuryRequest): Promise<JuryVote[]> {
  const messages = [{ role: "user" as const, content: juryPrompt(request) }];
  const chats = await Promise.all(
    JURY_MODELS.map((model) => completeChat({ model, messages, attested: false })),
  );
  return chats.map((chat) => {
    const parsed = parseJsonObject(chat.content);
    const requested = Number(parsed.delta_log_odds);
    if (!Number.isFinite(requested)) {
      throw new Error(`${chat.model}: delta_log_odds was not a number`);
    }
    const applied = capLogOddsDelta(requested);
    const reasoning = typeof parsed.reasoning === "string" ? parsed.reasoning : "";
    return {
      model: chat.model,
      requestedDeltaLogOdds: requested,
      appliedDeltaLogOdds: applied.delta,
      capped: applied.capped,
      reasoningHash: sha256(reasoning),
    };
  });
}

export function median(values: number[]): number {
  if (values.length === 0) throw new Error("median of an empty sample");
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * Combine jurors by the median adjustment. Do not extremize:
 * shared training data means agreement is less independent than it looks.
 */
export function combineJury(prior: { probability: number }, votes: JuryVote[]): JuryResult {
  if (votes.length === 0) throw new Error("jury produced no votes");
  const medianDeltaLogOdds = median(votes.map((vote) => vote.appliedDeltaLogOdds));
  const { delta } = capLogOddsDelta(medianDeltaLogOdds);
  const probability = logOddsToProb(probToLogOdds(prior.probability) + delta);
  const probabilities = votes.map((vote) =>
    logOddsToProb(probToLogOdds(prior.probability) + vote.appliedDeltaLogOdds),
  );
  return {
    votes,
    medianDeltaLogOdds: delta,
    probability,
    disagreement: Math.max(...probabilities) - Math.min(...probabilities),
  };
}
