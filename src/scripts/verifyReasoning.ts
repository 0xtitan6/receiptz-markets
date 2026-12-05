import { errorText } from "../config.js";
import { sha256 } from "../hash.js";
import { readTopic } from "../hedera/mirror.js";
import { readGameRecords } from "../game/reasoning.js";

/**
 * Check published agent reasoning against HCS.
 *
 *   npm run verify-reasoning [-- <game id>]
 *
 * For every entry in games/*.json: sha256(reasoning) must equal the stored hash,
 * and the HCS message at `seq` must carry the same reasoningHash, agent and game.
 * Reads only the public mirror node; no keys needed.
 */
async function main(): Promise<void> {
  const only = process.argv[2];
  const records = readGameRecords().filter((record) => !only || record.game === only);
  if (records.length === 0) throw new Error(only ? `No games/${only}.json` : "No games/*.json yet");

  let checked = 0;
  let failed = 0;
  const topics = new Map<string, Map<number, NonNullable<Awaited<ReturnType<typeof readTopic>>[number]["message"]>>>();
  for (const record of records) {
    if (!topics.has(record.topicId)) {
      const entries = await readTopic(record.topicId, 5000);
      topics.set(record.topicId, new Map(entries.filter((e) => e.message).map((e) => [e.sequenceNumber, e.message!])));
    }
    const bySeq = topics.get(record.topicId)!;
    let gameFailed = 0;
    for (const entry of record.entries) {
      checked += 1;
      const onChain = bySeq.get(entry.seq);
      const problems: string[] = [];
      if (sha256(entry.reasoning) !== entry.reasoningHash) problems.push("text does not match its own hash");
      if (!onChain) problems.push(`HCS #${entry.seq} not found`);
      else {
        if (onChain.reasoningHash !== entry.reasoningHash) problems.push(`HCS #${entry.seq} has a different reasoningHash`);
        if (onChain.game !== record.game) problems.push(`HCS #${entry.seq} is from game ${onChain.game}`);
        if (onChain.agent !== `${entry.agent}@${entry.accountId}`) problems.push(`HCS #${entry.seq} is from ${onChain.agent}`);
      }
      if (problems.length > 0) {
        gameFailed += 1;
        console.log(`  FAIL ${record.game} round ${entry.round} ${entry.agent}: ${problems.join("; ")}`);
      }
    }
    failed += gameFailed;
    console.log(`${record.game} (season ${record.season}, ${record.market}): ${record.entries.length - gameFailed}/${record.entries.length} forecasts match HCS`);
  }
  console.log(failed === 0 ? `All ${checked} published reasonings match their HCS hashes.` : `${failed} of ${checked} did not match.`);
  if (failed > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(errorText(error));
  process.exit(1);
});
