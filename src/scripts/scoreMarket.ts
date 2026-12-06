import { errorText, loadConfig } from "../config.js";
import { readTopic } from "../hedera/mirror.js";
import { readMarket } from "../hedera/trade.js";
import { gameMarketFromArgs } from "../game/markets.js";
import { alreadyScored, printScores, publishScores } from "../game/publishScores.js";
import { scoreMarket } from "../game/scoring.js";

/**
 * Score every agent and the swarm on one market, from HCS and the contract's final pools.
 *
 *   npm run score-market -- --market corepce --outcome yes            # read-only: print what would be scored
 *   npm run score-market -- --market corepce --value 0.3 --write      # after resolve: write release + scores to HCS
 *
 * Read-only by default, so it also answers "what if YES?" before a market resolves.
 * --write needs the market resolved on chain (its outcome is used) and refuses to score a market twice.
 * resolve-market calls the same code when given --value.
 */
function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const gameMarket = gameMarketFromArgs();
  const marketId = (process.env[gameMarket.marketIdEnv] ?? "").trim();
  if (!config.hcsTopicId || !config.marketContractId || !marketId) throw new Error(`HCS_TOPIC_ID, MARKET_CONTRACT_ID and ${gameMarket.marketIdEnv} are required`);
  const write = process.argv.includes("--write");
  const market = await readMarket({ ...config, marketId });

  let outcome = arg("outcome")?.toLowerCase();
  if (market.outcome === "yes" || market.outcome === "no") {
    if (outcome && outcome !== market.outcome) throw new Error(`The market resolved ${market.outcome}, not ${outcome}`);
    outcome = market.outcome;
  } else if (write) {
    throw new Error(`Market is ${market.outcome}; resolve it before writing scores (a void market is not scored)`);
  }
  if (outcome !== "yes" && outcome !== "no") throw new Error("--outcome yes|no is required until the market resolves");

  const tag = `${market.contractId}#${market.marketId}`;
  const topic = await readTopic(config.hcsTopicId, 100_000);
  const score = scoreMarket(topic, tag, outcome, { yes: market.yesPool, no: market.noPool });
  if (!write) console.log(market.outcome === "unresolved" ? "(Hypothetical: the market has not resolved.)" : "(Read-only.)");
  printScores(score);
  if (!write) return;

  const value = Number(arg("value"));
  if (arg("value") === undefined || !Number.isFinite(value)) throw new Error("--value <official first print> is required with --write");
  if (alreadyScored(topic, tag)) throw new Error(`A release message for ${tag} is already on HCS; not scoring twice`);
  const seq = await publishScores(score, value);
  console.log(`Release written to HCS #${seq}, followed by ${score.agents.length + (score.swarm ? 1 : 0)} score message(s).`);
}

main().catch((error: unknown) => {
  console.error(errorText(error));
  process.exit(1);
});
