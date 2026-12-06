import type { HcsLogMessage } from "../types.js";

export const TESTNET_MIRROR = "https://testnet.mirrornode.hedera.com";

export interface TopicEntry {
  sequenceNumber: number;
  consensusTimestamp: string;
  /** Parsed JSON body, or undefined when the message is not one JSON object. */
  message?: HcsLogMessage;
  raw: string;
}

interface MirrorMessage {
  sequence_number: number;
  consensus_timestamp: string;
  message: string;
}

interface MirrorPage {
  messages?: MirrorMessage[];
  links?: { next?: string | null };
}

function parseEntry(item: MirrorMessage): TopicEntry {
  const raw = Buffer.from(item.message, "base64").toString("utf8");
  let message: HcsLogMessage | undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) message = parsed as HcsLogMessage;
  } catch {
    message = undefined;
  }
  return {
    sequenceNumber: item.sequence_number,
    consensusTimestamp: item.consensus_timestamp,
    message,
    raw,
  };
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
    for (const item of page.messages ?? []) entries.push(parseEntry(item));
    next = page.links?.next;
  }
  return entries.slice(0, limit);
}

/**
 * Every message on the topic, oldest first. Throws if the topic is longer
 * than `maxMessages`, so a score run cannot silently skip the tail.
 */
export async function readEntireTopic(topicId: string, maxMessages = 10_000): Promise<TopicEntry[]> {
  const entries: TopicEntry[] = [];
  let next: string | null | undefined = `/api/v1/topics/${encodeURIComponent(topicId)}/messages?order=asc&limit=100`;
  while (next) {
    if (entries.length >= maxMessages) {
      throw new Error(`Topic ${topicId} has more than ${maxMessages} messages`);
    }
    const response = await fetch(`${TESTNET_MIRROR}${next}`, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Mirror node ${response.status} for topic ${topicId}`);
    const page = (await response.json()) as MirrorPage;
    for (const item of page.messages ?? []) entries.push(parseEntry(item));
    next = page.links?.next;
  }
  return entries;
}

/**
 * True when the topic already holds a trade made with --demo. The demo bypass is good for one trade.
 * Scans oldest-first and stops at the first demo trade, which sits near the start of the topic,
 * so the check never misses it and usually reads a single page.
 */
export async function demoTradeUsed(topicId: string, maxPages = 200): Promise<boolean> {
  let next: string | null | undefined = `/api/v1/topics/${encodeURIComponent(topicId)}/messages?order=asc&limit=100`;
  for (let page = 0; next && page < maxPages; page += 1) {
    const response = await fetch(`${TESTNET_MIRROR}${next}`, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Mirror node ${response.status} for topic ${topicId}`);
    const body = (await response.json()) as MirrorPage;
    for (const item of body.messages ?? []) {
      try {
        const message = JSON.parse(Buffer.from(item.message, "base64").toString("utf8")) as Partial<HcsLogMessage>;
        if (message.kind === "trade" && message.demo === true) return true;
      } catch {
        // not a JSON message; skip
      }
    }
    next = body.links?.next;
  }
  // Refuse rather than allow a second demo trade if the topic is too long to scan.
  if (next) throw new Error(`Topic ${topicId} is longer than ${maxPages * 100} messages; cannot confirm the demo trade is unused`);
  return false;
}
