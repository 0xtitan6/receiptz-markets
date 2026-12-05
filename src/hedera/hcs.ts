import { TopicId, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import { loadConfig } from "../config.js";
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

function payload(message: HcsLogMessage): string {
  const full = JSON.stringify(message);
  if (Buffer.byteLength(full) <= CHUNK_BYTES) return full;
  const trimmed = JSON.stringify({ ...message, signature: undefined });
  if (Buffer.byteLength(trimmed) <= CHUNK_BYTES) return trimmed;
  throw new Error(`HCS payload is ${Buffer.byteLength(trimmed)} bytes; the chunk limit is ${CHUNK_BYTES}`);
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
