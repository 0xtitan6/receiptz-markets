import { errorText, loadConfig } from "../config.js";
import { readTopic } from "../hedera/mirror.js";
import { recoverSigner } from "../near/client.js";

/**
 * Check every signed forecast on the HCS topic, offline from the model provider.
 *
 *   npm run verify-signatures [-- <topic id>] [--expect 0x...]
 *
 * The TEE model signs "modelId:requestHash:responseHash" (EIP-191). For each
 * forecast message this recovers the signer from the hashes and signature stored
 * on HCS. With --expect, the signer must equal that address (for example the
 * signing address in NEAR AI's attestation report for the model).
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const expectIndex = args.indexOf("--expect");
  const expected = expectIndex >= 0 ? args[expectIndex + 1]?.toLowerCase() : undefined;
  const topicId = args.find((arg, i) => !arg.startsWith("--") && i !== expectIndex + 1) ?? loadConfig().hcsTopicId;
  if (!topicId) throw new Error("No topic id. Pass one, or set HCS_TOPIC_ID.");

  const entries = (await readTopic(topicId, Number.MAX_SAFE_INTEGER)).filter((e) => e.message?.kind === "forecast");
  if (entries.length === 0) throw new Error("No forecast messages on this topic");
  let failed = 0;
  for (const entry of entries.reverse()) {
    const m = entry.message!;
    if (!m.signature || !m.modelId || !m.requestHash || !m.responseHash) {
      // An unsigned forecast is a failure, not a skip: nothing ties it to the attested model.
      failed += 1;
      console.log(`#${entry.sequenceNumber}  FAIL: no signature on HCS, so it cannot be verified`);
      continue;
    }
    const signer = recoverSigner(`${m.modelId}:${m.requestHash}:${m.responseHash}`, m.signature);
    const problems: string[] = [];
    if (!signer) problems.push("signature does not parse");
    if (signer && m.signer && signer.toLowerCase() !== m.signer.toLowerCase()) problems.push(`logged signer ${m.signer} differs`);
    if (signer && expected && signer.toLowerCase() !== expected) problems.push(`expected ${expected}`);
    if (problems.length > 0) failed += 1;
    console.log(`#${entry.sequenceNumber}  ${m.modelId}  signer ${signer ?? "?"}  ${problems.length ? `FAIL: ${problems.join("; ")}` : "ok"}`);
  }
  if (failed > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(errorText(error));
  process.exit(1);
});
