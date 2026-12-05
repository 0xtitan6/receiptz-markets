import { capLogOddsDelta, logOddsToProb, probToLogOdds } from "../logodds.js";
import type { JuryResult, JuryVote, LeadingIndicators, Prior, Resolution } from "../types.js";
import { NotImplemented } from "../errors.js";

/**
 * Different labs, via NEAR AI Incognito (gateway signatures).
 * Exact model ids are not pinned yet. A TEE-only jury is rejected:
 * the attested models share one operator, so they are not independent.
 */
export const JURY_LABS = ["claude", "gpt", "gemini", "grok"] as const;

export interface JuryRequest {
  rule: Resolution;
  prior: Prior;
  indicators: LeadingIndicators;
}

/**
 * Ask each lab for a capped log-odds adjustment to the prior.
 * The prompt states the base rate as a fact. It does not say "reason like a Bayesian".
 * Every time the cap binds, the vote records `capped: true` so it can be logged.
 */
export async function collectVotes(request: JuryRequest): Promise<JuryVote[]> {
  void request;
  throw new NotImplemented("jury/near");
}

export function median(values: number[]): number {
  if (values.length === 0) {
    throw new Error("median of an empty sample");
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  const left = sorted[mid - 1] ?? 0;
  const right = sorted[mid] ?? 0;
  return (left + right) / 2;
}

/**
 * Combine jurors by the median adjustment. Do not extremize:
 * shared training data means agreement is less independent than it looks.
 */
export function combineJury(prior: Prior, votes: JuryVote[]): JuryResult {
  if (votes.length === 0) {
    throw new Error("jury produced no votes");
  }
  const medianDeltaLogOdds = median(votes.map((vote) => vote.appliedDeltaLogOdds));
  const { delta } = capLogOddsDelta(medianDeltaLogOdds);
  const probability = logOddsToProb(probToLogOdds(prior.probability) + delta);
  const probabilities = votes.map((vote) =>
    logOddsToProb(probToLogOdds(prior.probability) + vote.appliedDeltaLogOdds),
  );
  const disagreement = Math.max(...probabilities) - Math.min(...probabilities);
  return { votes, medianDeltaLogOdds: delta, probability, disagreement };
}
