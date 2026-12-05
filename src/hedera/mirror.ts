import type { HcsLogMessage } from "../types.js";

export const TESTNET_MIRROR = "https://testnet.mirrornode.hedera.com";

export interface TopicEntry {
  sequenceNumber: number;
  consensusTimestamp: string;
  /** Parsed JSON body, or undefined when the message is not one JSON object. */
  message?: HcsLogMessage;
  raw: string;
}

interface MirrorPage {
  messages?: Array<{ sequence_number: number; consensus_timestamp: string; message: string }>;
  links?: { next?: string | null };
}

/**
 * Read a topic from the public testnet mirror node, newest first. No key needed.
 * Follows `links.next` until `limit` messages are read or the topic runs out.
 */
export async function readTopic(topicId: string, limit = 100): Promise<TopicEntry[]> {
  const entries: TopicEntry[] = [];
  let next: string | null | undefined = `/api/v1/topics/${encodeURIComponent(topicId)}/messages?order=desc&limit=${Math.min(limit, 100)}`;
  while (next && entries.length < limit) {
    const response = await fetch(`${TESTNET_MIRROR}${next}`, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Mirror node ${response.status} for topic ${topicId}`);
    const page = (await response.json()) as MirrorPage;
    for (const item of page.messages ?? []) {
      const raw = Buffer.from(item.message, "base64").toString("utf8");
      let message: HcsLogMessage | undefined;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) message = parsed as HcsLogMessage;
      } catch {
        message = undefined;
      }
      entries.push({
        sequenceNumber: item.sequence_number,
        consensusTimestamp: item.consensus_timestamp,
        message,
        raw,
      });
    }
    next = page.links?.next;
  }
  return entries.slice(0, limit);
}

/** True when the topic already holds a trade made with --demo. The demo bypass is good for one trade. */
export async function demoTradeUsed(topicId: string): Promise<boolean> {
  // Read the whole topic: the demo trade is near the start and must never scroll out of view.
  const entries = await readTopic(topicId, Number.MAX_SAFE_INTEGER);
  return entries.some((entry) => entry.message?.kind === "trade" && entry.message.demo === true);
}
