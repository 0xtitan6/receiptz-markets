import { NotImplemented } from "../errors.js";
import type { HcsLogMessage } from "../types.js";

export interface HcsReceipt {
  transactionId: string;
  /** Consensus timestamp from the receipt. Do not act on a log until this exists. */
  consensusTimestamp: string;
}

/**
 * Append one audit message and wait for the receipt.
 *
 * SDK target: @hashgraph/hedera-agent-kit v4 and @hiero-ledger/sdk.
 * The older hedera-agent-kit package is deprecated. Do not rely on the
 * Agent Kit audit hook: a failed write only hits the console.
 * Messages are chunked at 1,024 bytes. Read them back from the mirror
 * node; the body comes back base64-encoded.
 *
 * A pass is logged with the same care as a trade.
 */
export async function appendHcsLog(message: HcsLogMessage): Promise<HcsReceipt> {
  void message;
  throw new NotImplemented("hedera/hcs");
}
