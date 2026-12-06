import { ContractFunctionParameters, ContractId } from "@hiero-ledger/sdk";
import { errorText, loadConfig } from "../config.js";
import { hederaClient } from "../hedera/client.js";
import { accountEvmAddress, callMarket, queryMarket, redeemableTinybars, tinybarsToHbar } from "../hedera/trade.js";
import { loadAgentAccounts, loadPastSeasonAccounts } from "../game/agents.js";
import { gameMarketFromArgs } from "../game/markets.js";
import { readEntireTopic } from "../hedera/mirror.js";
import { planScores, printPlan, publishPlan } from "../scoring/publish.js";
import { resolvedYes } from "../scoring/scorer.js";

/**
 * Owner resolves the market after the close, then the operator redeems.
 *
 *   npm run resolve-market -- yes|no|void --value <official first print> [--market cpi|fed|payrolls|unemployment|corecpi|gdp|corepce]
 *
 * After resolving, it writes the official first print, a score for every forecast, and each
 * agent's and the swarm's standing to HCS, the same as `npm run score` (src/scoring/publish.ts).
 *
 * Resolve from the first print only (see the rules string stored on chain). The contract lets the
 * owner resolve from its close, a minute before the release, so this script refuses to resolve
 * before the scheduled release time.
 *
 * Redeeming costs gas even when it reverts, so each account's payout is read first (free, through
 * the mirror node) and only accounts with something to collect send a redeem, with a small gas limit.
 */
const REDEEM_GAS = 300_000;
const OUTCOME_CODES = { yes: 1, no: 2, void: 3 } as const;

async function main(): Promise<void> {
  const arg = (process.argv[2] ?? "").toLowerCase();
  if (!(arg in OUTCOME_CODES)) throw new Error("Usage: npm run resolve-market -- yes|no|void");
  const code = OUTCOME_CODES[arg as keyof typeof OUTCOME_CODES];
  const valueIndex = process.argv.indexOf("--value");
  const valueText = valueIndex >= 0 ? (process.argv[valueIndex + 1] ?? "") : "";
  const officialValue = Number(valueText);
  if (arg !== "void" && (valueText.trim() === "" || !Number.isFinite(officialValue))) {
    throw new Error("--value <official first print> is required, so the release and scores can go on HCS");
  }

  const config = loadConfig();
  const market = gameMarketFromArgs();
  // Resolving can't be undone: check the print gives this outcome under the contract first.
  if (arg !== "void" && resolvedYes(market.rule, officialValue) !== (arg === "yes")) {
    throw new Error(`--value ${officialValue} resolves ${arg === "yes" ? "NO" : "YES"} under this contract, not ${arg.toUpperCase()}`);
  }
  const marketIdRaw = (process.env[market.marketIdEnv] ?? "").trim();
  if (!config.marketContractId || !marketIdRaw) throw new Error(`MARKET_CONTRACT_ID and ${market.marketIdEnv} are required`);
  const contractId = ContractId.fromString(config.marketContractId);
  const marketId = Number(marketIdRaw);
  if (Date.now() < new Date(market.rule.releaseAt).getTime()) {
    throw new Error(`Not resolving before the release at ${market.rule.releaseAt}`);
  }
  const client = hederaClient(config);
  try {
    const before = await queryMarket(client, contractId, marketId);
    if (before.outcome === "unresolved") {
      const resolved = await callMarket(
        client,
        contractId,
        "resolve",
        new ContractFunctionParameters().addUint256(marketId).addUint8(code),
      );
      console.log(`Resolved (${resolved.transactionId})`);
    }
    const after = await queryMarket(client, contractId, marketId);
    console.log(`Outcome ${after.outcome}`);
    if ((after.outcome === "yes" || after.outcome === "no") && config.hcsTopicId) {
      // Scores go on HCS before anyone redeems, from data already public there.
      const tag = `${contractId.toString()}#${marketId}`;
      // Idempotent: a re-run writes only what is missing (see src/scoring/publish.ts).
      const plan = planScores({
        rule: market.rule,
        market: tag,
        outcome: after.outcome === "yes" ? 1 : 0,
        valueText,
        pools: { yes: after.yesPool, no: after.noPool },
        entries: await readEntireTopic(config.hcsTopicId),
      });
      printPlan(plan);
      await publishPlan(plan);
    }
    if (!config.hederaAccountId) throw new Error("HEDERA_ACCOUNT_ID is required");
    await redeemFor("operator", config.hederaAccountId, client, contractId, marketId);
  } finally {
    client.close();
  }

  // Game agents redeem from their own accounts.
  let agents: ReturnType<typeof loadAgentAccounts> = [];
  try {
    // Past seasons' agents keep their positions and redeem too.
    agents = [...loadAgentAccounts(), ...loadPastSeasonAccounts()];
  } catch {
    agents = [];
  }
  for (const agent of agents) {
    const agentClient = hederaClient({ ...config, hederaAccountId: agent.accountId, hederaPrivateKey: agent.privateKey });
    try {
      await redeemFor(`${agent.name} ${agent.accountId}`, agent.accountId, agentClient, contractId, marketId);
    } finally {
      agentClient.close();
    }
  }
}

async function redeemFor(
  label: string,
  accountId: string,
  client: ReturnType<typeof hederaClient>,
  contractId: ContractId,
  marketId: number,
): Promise<void> {
  try {
    const { payout, redeemed } = await redeemableTinybars(contractId, marketId, await accountEvmAddress(accountId));
    if (redeemed) return console.log(`${label}: already redeemed`);
    if (payout === 0n) return console.log(`${label}: nothing to redeem (no gas spent)`);
    const result = await callMarket(client, contractId, "redeem", new ContractFunctionParameters().addUint256(marketId), undefined, REDEEM_GAS);
    console.log(`${label}: redeemed ${tinybarsToHbar(result.uint256Result)} HBAR (${result.transactionId})`);
  } catch (error) {
    console.log(`${label}: not redeemed (${errorText(error)})`);
  }
}

main().catch((error: unknown) => {
  console.error(errorText(error));
  process.exit(1);
});
