import { TopicCreateTransaction } from "@hiero-ledger/sdk";
import { loadConfig, writeEnvValue } from "../config.js";
import { hederaClient, operatorKey } from "../hedera/client.js";

/**
 * Create the forecast log topic once, then write its id into .env.
 * Submit and admin keys are the operator, so other accounts cannot append.
 * Anyone can still read the topic through the mirror node.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  if (!config.hederaAccountId || !config.hederaPrivateKey) {
    throw new Error("HEDERA_ACCOUNT_ID and HEDERA_PRIVATE_KEY are required");
  }
  if (config.hcsTopicId) {
    console.log(`HCS_TOPIC_ID is already ${config.hcsTopicId}`);
    return;
  }

  const key = operatorKey(config.hederaPrivateKey);
  const client = hederaClient(config);
  try {
    const response = await new TopicCreateTransaction()
      .setTopicMemo("Receiptz Markets forecast log")
      .setAdminKey(key.publicKey)
      .setSubmitKey(key.publicKey)
      .execute(client);
    const receipt = await response.getReceipt(client);
    const status = receipt.status.toString();
    if (status !== "SUCCESS" || !receipt.topicId) {
      throw new Error(`Topic create status ${status}`);
    }
    const topicId = receipt.topicId.toString();
    writeEnvValue("HCS_TOPIC_ID", topicId);
    console.log(`Created topic ${topicId}`);
    console.log("Wrote HCS_TOPIC_ID into .env");
  } finally {
    client.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
