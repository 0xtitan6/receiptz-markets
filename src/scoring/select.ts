import type { TopicEntry } from "../hedera/mirror.js";
import type { HcsLogMessage } from "../types.js";

export interface PendingScore {
  sequenceNumber: number;
  message: HcsLogMessage;
}

/**
 * A committed probability: the pipeline forecast, a game bet, a swarm decision,
 * or a game hold (a pass that is not citing an earlier bet).
 * Trade fills and "trade failed" passes cite that earlier message, so they are not scored again.
 */
export function isScorable(message: HcsLogMessage): boolean {
  if (typeof message.probability !== "number" || message.probability < 0 || message.probability > 1) return false;
  if (message.kind === "forecast" || message.kind === "bet" || message.kind === "decision") return true;
  return message.kind === "pass" && message.forecastSeq === undefined;
}

/** Forecasts on `market` ("0.0.x#n") that do not already have a score message citing them. */
export function forecastsToScore(entries: TopicEntry[], market: string): PendingScore[] {
  const scored = new Set<number>();
  for (const entry of entries) {
    const message = entry.message;
    if (message?.kind === "score" && message.market === market && message.forecastSeq !== undefined) {
      scored.add(message.forecastSeq);
    }
  }
  return entries
    .filter((entry) => {
      const message = entry.message;
      return message !== undefined && message.market === market && isScorable(message) && !scored.has(entry.sequenceNumber);
    })
    .map((entry) => ({ sequenceNumber: entry.sequenceNumber, message: entry.message as HcsLogMessage }))
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber);
}

/** The release message already on this topic for the market, if one was written. */
export function priorRelease(entries: TopicEntry[], market: string): TopicEntry | undefined {
  return entries.find((entry) => entry.message?.kind === "release" && entry.message.market === market);
}
