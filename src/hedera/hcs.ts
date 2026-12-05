import { TopicId, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import { loadConfig, redactSecrets } from "../config.js";
import type { HcsLogMessage } from "../types.js";
import { hederaClient } from "./client.js";

export interface HcsReceipt {
  transactionId: string;
  /** Consensus timestamp from the transaction record. Do not act on a log until this exists. */
  consensusTimestamp: string;
  /** Position of this message in the topic. Later messages cite it. */
  sequenceNumber: number;
}

const CHUNK_BYTES = 1024;

/**
 * Serialize one message for HCS. Secrets are scrubbed from every message as a backstop.
 * If it is over 1,024 bytes the free-text note is dropped first; a signature is never
 * dropped silently: a signed message that still doesn't fit is an error.
 */
export function payload(message: HcsLogMessage): string {
  const scrub = (m: HcsLogMessage) => redactSecrets(JSON.stringify(m));
  const full = scrub(message);
  if (Buffer.byteLength(full) <= CHUNK_BYTES) return full;
  const withoutNote = scrub({ ...message, note: undefined });
  if (Buffer.byteLength(withoutNote) <= CHUNK_BYTES) return withoutNote;
  throw new Error(
    `HCS payload is ${Buffer.byteLength(withoutNote)} bytes without its note; the chunk limit is ${CHUNK_BYTES}${message.signature ? " (refusing to drop the signature)" : ""}`,
  );
}

/**
 * Append one audit message and wait for the receipt and the consensus record.
 * The topic submit key is the operator, set when the topic is created.
 * Messages are one JSON object, kept inside a single 1,024-byte chunk.
 */
export async function appendHcsLog(message: HcsLogMessage): Promise<HcsReceipt> {
  const config = loadConfig();
  if (!config.hcsTopicId) {
    throw new Error("HCS_TOPIC_ID is empty. Run npm run create-topic first.");
  }
  const client = hederaClient(config);
  try {
    const response = await new TopicMessageSubmitTransaction()
      .setTopicId(TopicId.fromString(config.hcsTopicId))
      .setMessage(payload(message))
      .execute(client);
    const receipt = await response.getReceipt(client);
    const status = receipt.status.toString();
    if (status !== "SUCCESS") throw new Error(`HCS submit status ${status}`);
    const record = await response.getRecord(client);
    const transactionId = response.transactionId.toString();
    if (!receipt.topicSequenceNumber) throw new Error("HCS receipt had no sequence number");
    return {
      transactionId,
      consensusTimestamp: record.consensusTimestamp.toString(),
      sequenceNumber: Number(receipt.topicSequenceNumber.toString()),
    };
  } finally {
    client.close();
  }
}
