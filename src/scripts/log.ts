import { errorText, loadConfig } from "../config.js";
import { readTopic } from "../hedera/mirror.js";

/**
 * Print the forecast log from the public testnet mirror node, newest first.
 *
 *   npm run log [-- <topicId>] [-- --limit 25]
 */
function consensusTime(timestamp: string): string {
  const seconds = Number(timestamp.split(".")[0]);
  return Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : timestamp;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const limitIndex = args.indexOf("--limit");
  const limit = limitIndex >= 0 ? Number(args[limitIndex + 1]) : 25;
  const positional = args.filter((arg, index) => !arg.startsWith("--") && args[index - 1] !== "--limit");
  const topicId = positional[0] ?? loadConfig().hcsTopicId;
  if (!topicId) throw new Error("No topic id. Pass one, or set HCS_TOPIC_ID.");

  const entries = await readTopic(topicId, Number.isFinite(limit) && limit > 0 ? limit : 25);
  console.log(`Topic ${topicId}  https://hashscan.io/testnet/topic/${topicId}`);
  console.log(`${entries.length} message(s), newest first`);
  for (const entry of entries) {
    const m = entry.message;
    console.log("");
    if (!m || typeof m.kind !== "string") {
      console.log(`#${entry.sequenceNumber}  ${consensusTime(entry.consensusTimestamp)}  (not a Receiptz message) ${entry.raw.slice(0, 200)}`);
      continue;
    }
    const demo = m.demo ? "  [DEMO]" : "";
    console.log(`#${entry.sequenceNumber}  ${m.kind.toUpperCase()}${demo}  ${consensusTime(entry.consensusTimestamp)}`);
    const lines: Array<[string, unknown]> = [
      ["forecast", m.forecastId],
      ["game", m.game !== undefined ? `${m.season !== undefined ? `season ${m.season} ` : ""}${m.game}${m.round !== undefined ? ` round ${m.round}` : ""}` : undefined],
      ["agent", m.agent],
      ["swarm forecast", m.swarmProbability],
      ["order", m.order],
      ["market", m.market],
      ["probability", m.probability],
      ["benchmark price", m.marketPrice],
      ["venue price", m.venuePrice],
      ["edge / gate", m.edge !== undefined && m.gate !== undefined ? `${m.edge} / ${m.gate}` : undefined],
      ["action", m.action && m.side ? `${m.action} ${m.side}` : m.action],
      ["stake HBAR", m.stakeHbar],
      ["fill price", m.fillPrice],
      ["tx", m.txId],
      ["forecast fee", m.feeHbar !== undefined ? `${m.feeHbar} HBAR${m.feeTxId ? ` (${m.feeTxId})` : ""}` : undefined],
      ["balance HBAR", m.balanceHbar],
      ["cites forecast", m.forecastSeq !== undefined ? `#${m.forecastSeq}` : undefined],
      [m.agent ? "model" : "committer", m.modelId],
      ["request hash", m.requestHash],
      ["response hash", m.responseHash],
      ["reasoning hash", m.reasoningHash],
      ["signed", m.signature ? (m.signer ? `yes, by ${m.signer}` : "yes") : undefined],
      ["outcome", m.outcome === undefined ? undefined : m.outcome === 1 ? "YES" : "NO"],
      ["first print", m.officialValue],
      ["brier", m.brier],
      ["benchmark brier", m.benchmarkBrier],
      ["forecasts scored", m.forecasts],
      ["payout", m.payoutHbar === undefined ? undefined : `${m.payoutHbar} HBAR`],
      ["P&L", m.pnlHbar === undefined ? undefined : `${m.pnlHbar} HBAR`],
      ["release hash", m.releaseHash],
      ["note", m.note],
    ];
    for (const [label, value] of lines) {
      if (value !== undefined && value !== null && value !== "") console.log(`  ${label.padEnd(15)} ${String(value)}`);
    }
  }
}

main().catch((error: unknown) => {
  console.error(errorText(error));
  process.exit(1);
});
