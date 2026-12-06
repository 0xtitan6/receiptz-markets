import { errorText, loadConfig } from "../config.js";
import { gameMarketFromArgs } from "../game/markets.js";
import { sha256 } from "../hash.js";
import { appendHcsLog } from "../hedera/hcs.js";
import { readEntireTopic } from "../hedera/mirror.js";
import { brierScore, resolvedYes } from "../scoring/scorer.js";
import { forecastsToScore, priorRelease } from "../scoring/select.js";

/**
 * After the release, hash the first print and write a Brier score for every
 * committed forecast on that market.
 *
 *   npm run score -- yes|no --value <first print> [--market cpi] [--dry-run]
 *
 * `--value` is the official first print in the contract's own units
 * (CPI percent, jobs, unemployment rate, or Fed basis points). YES/NO has to
 * match that number under the contract. Closing line value is not written.
 * Refuses to run before `releaseAt`.
 */
function flag(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : undefined;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

async function main(): Promise<void> {
  const outcomeArg = process.argv.find((arg) => arg === "yes" || arg === "no");
  if (!outcomeArg) {
    throw new Error("Usage: npm run score -- yes|no --value <first print> [--market cpi] [--dry-run]");
  }
  const valueText = flag("--value");
  if (valueText === undefined) throw new Error("--value is the official first print");
  const officialValue = Number(valueText);
  if (!Number.isFinite(officialValue)) throw new Error("--value must be a number");

  const gameMarket = gameMarketFromArgs();
  const config = loadConfig();
  const marketId = (process.env[gameMarket.marketIdEnv] ?? "").trim();
  if (!config.marketContractId || !marketId || !config.hcsTopicId) {
    throw new Error(`MARKET_CONTRACT_ID, ${gameMarket.marketIdEnv}, and HCS_TOPIC_ID are required`);
  }
  if (Date.now() < new Date(gameMarket.rule.releaseAt).getTime()) {
    throw new Error(`Release ${gameMarket.rule.releaseAt} has not happened. Refusing to score.`);
  }

  const outcome: 0 | 1 = outcomeArg === "yes" ? 1 : 0;
  const printSaysYes = resolvedYes(gameMarket.rule, officialValue);
  if (printSaysYes !== (outcome === 1)) {
    throw new Error(
      `--value ${officialValue} resolves ${printSaysYes ? "YES" : "NO"} under this contract, not ${outcomeArg.toUpperCase()}`,
    );
  }

  const market = `${config.marketContractId}#${marketId}`;
  const releaseHash = sha256(valueText.trim());
  const entries = await readEntireTopic(config.hcsTopicId);
  const existing = priorRelease(entries, market);
  if (existing?.message?.releaseHash && existing.message.releaseHash !== releaseHash) {
    throw new Error(`HCS #${existing.sequenceNumber} already records a different first print for ${market}`);
  }

  const pending = forecastsToScore(entries, market);
  const briers = pending.map((item) => brierScore(item.message.probability ?? 0, outcome));
  const mean = briers.length === 0 ? undefined : briers.reduce((sum, score) => sum + score, 0) / briers.length;

  console.log(gameMarket.rule.question);
  console.log(`Market ${market}  first print ${valueText.trim()} → ${outcomeArg.toUpperCase()}`);
  console.log(`Release hash ${releaseHash}`);
  console.log(`${pending.length} forecast(s)${mean === undefined ? "" : `, mean Brier ${mean.toFixed(4)}`}`);
  for (const item of pending) {
    const probability = item.message.probability ?? 0;
    const who = item.message.agent ?? item.message.kind;
    console.log(`  #${item.sequenceNumber}  ${who}  ${probability}  brier ${brierScore(probability, outcome).toFixed(4)}`);
  }

  if (process.argv.includes("--dry-run")) {
    console.log("Dry run: nothing written.");
    return;
  }

  if (!existing) {
    const receipt = await appendHcsLog({
      kind: "release",
      forecastId: gameMarket.rule.kalshiTicker,
      committedAt: new Date().toISOString(),
      market,
      outcome,
      officialValue,
      releaseHash,
      note: "first print",
    });
    console.log(`Release written to HCS #${receipt.sequenceNumber}`);
  } else {
    console.log(`First print already on HCS #${existing.sequenceNumber}`);
  }

  for (const item of pending) {
    const message = item.message;
    const probability = message.probability ?? 0;
    const receipt = await appendHcsLog({
      kind: "score",
      forecastId: message.forecastId || `${market}#${item.sequenceNumber}`,
      committedAt: new Date().toISOString(),
      market,
      probability,
      outcome,
      officialValue,
      brier: round6(brierScore(probability, outcome)),
      releaseHash,
      forecastSeq: item.sequenceNumber,
      agent: message.agent,
      game: message.game,
      season: message.season,
      modelId: message.modelId,
    });
    console.log(`Score for #${item.sequenceNumber} written to HCS #${receipt.sequenceNumber}`);
  }
}

main().catch((error: unknown) => {
  console.error(errorText(error));
  process.exit(1);
});
