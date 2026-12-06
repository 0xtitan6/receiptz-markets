import { errorText, loadConfig } from "../config.js";
import { gameMarketFromArgs } from "../game/markets.js";
import { readEntireTopic } from "../hedera/mirror.js";
import { readMarket } from "../hedera/trade.js";
import { planScores, printPlan, publishPlan } from "../scoring/publish.js";

/**
 * After the release, write the first print, a Brier score for every committed forecast on the
 * market, and each agent's standing (Brier vs the outside price, payout, P&L) to HCS.
 *
 *   npm run score -- yes|no --value <first print> [--market cpi] [--dry-run]
 *
 * `--value` is the official first print in the contract's own units (CPI percent, jobs,
 * unemployment rate, GDP percent, or Fed basis points), and YES/NO has to match it under the
 * contract. --dry-run writes nothing and works any time, so before the release it shows what
 * each outcome would mean (against the current pools). Writing needs the release to have
 * happened and the market resolved on chain to the same outcome. resolve-market runs the same
 * code right after it resolves. Closing line value is not computed.
 */
function flag(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : undefined;
}

async function main(): Promise<void> {
  const outcomeArg = process.argv.find((arg) => arg === "yes" || arg === "no");
  if (!outcomeArg) throw new Error("Usage: npm run score -- yes|no --value <first print> [--market cpi] [--dry-run]");
  const valueText = flag("--value");
  if (valueText === undefined) throw new Error("--value is the official first print");
  const dryRun = process.argv.includes("--dry-run");

  const gameMarket = gameMarketFromArgs();
  const config = loadConfig();
  const marketId = (process.env[gameMarket.marketIdEnv] ?? "").trim();
  if (!config.marketContractId || !marketId || !config.hcsTopicId) {
    throw new Error(`MARKET_CONTRACT_ID, ${gameMarket.marketIdEnv}, and HCS_TOPIC_ID are required`);
  }
  const released = Date.now() >= new Date(gameMarket.rule.releaseAt).getTime();
  if (!dryRun && !released) throw new Error(`Release ${gameMarket.rule.releaseAt} has not happened. Refusing to score (use --dry-run for a what-if).`);

  const state = await readMarket({ ...config, marketId });
  if (!dryRun && state.outcome !== outcomeArg) {
    throw new Error(`The market is ${state.outcome} on chain, not ${outcomeArg}. Resolve it first (npm run resolve-market).`);
  }

  console.log(gameMarket.rule.question);
  if (dryRun && state.outcome === "unresolved") console.log("(What-if: the market has not resolved; payouts use the current pools.)");
  const plan = planScores({
    rule: gameMarket.rule,
    market: `${state.contractId}#${state.marketId}`,
    outcome: outcomeArg === "yes" ? 1 : 0,
    valueText,
    pools: { yes: state.yesPool, no: state.noPool },
    entries: await readEntireTopic(config.hcsTopicId),
  });
  printPlan(plan);
  if (dryRun) {
    console.log("Dry run: nothing written.");
    return;
  }
  await publishPlan(plan);
}

main().catch((error: unknown) => {
  console.error(errorText(error));
  process.exit(1);
});
