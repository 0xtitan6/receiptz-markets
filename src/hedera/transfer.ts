import { AccountId, Hbar, TransferTransaction } from "@hiero-ledger/sdk";
import { loadConfig } from "../config.js";
import { hederaClient } from "./client.js";

/**
 * Send HBAR from one account to another, signed by the sender.
 * Used for the agents' forecast fee: each agent pays the operator to think.
 * Returns the transaction id. Throws unless the status is SUCCESS.
 */
export async function payHbar(
  from: { accountId: string; privateKey: string },
  to: string,
  tinybars: bigint,
  memo: string,
): Promise<string> {
  const config = loadConfig();
  const client = hederaClient({ ...config, hederaAccountId: from.accountId, hederaPrivateKey: from.privateKey });
  try {
    const amount = Hbar.fromTinybars(tinybars.toString());
    const response = await new TransferTransaction()
      .addHbarTransfer(AccountId.fromString(from.accountId), amount.negated())
      .addHbarTransfer(AccountId.fromString(to), amount)
      .setTransactionMemo(memo.slice(0, 100))
      .setMaxTransactionFee(new Hbar(1))
      .execute(client);
    const receipt = await response.getReceipt(client);
    const status = receipt.status.toString();
    if (status !== "SUCCESS") throw new Error(`transfer status ${status}`);
    return response.transactionId.toString();
  } finally {
    client.close();
  }
}
