import { ContractFunctionParameters, ContractId } from "@hiero-ledger/sdk";
import { errorText, loadConfig } from "../config.js";
import { hederaClient } from "../hedera/client.js";
import { accountEvmAddress, callMarket, queryMarket, redeemableTinybars, tinybarsToHbar } from "../hedera/trade.js";
import { loadAgentAccounts, loadPastSeasonAccounts } from "../game/agents.js";
import { gameMarketFromArgs } from "../game/markets.js";
import { alreadyScored, printScores, publishScores } from "../game/publishScores.js";
import { scoreMarket } from "../game/scoring.js";
import { readTopic } from "../hedera/mirror.js";

/**
 * Owner resolves the market after the close, then the operator redeems.
 *
 *   npm run resolve-market -- yes|no|void --value <official first print> [--market cpi|fed|payrolls|unemployment|corecpi|gdp|corepce]
 *
 * After resolving, it writes the official first print and every agent's score (and the swarm's)
 * to HCS, from the agents' own HCS messages and the final pools (see src/game/scoring.ts).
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
  const officialValue = valueIndex >= 0 ? Number(process.argv[valueIndex + 1]) : NaN;
  if (arg !== "void" && !Number.isFinite(officialValue)) {
    throw new Error("--value <official first print> is required, so the release and scores can go on HCS");
  }

  const config = loadConfig();
  const market = gameMarketFromArgs();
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
      const topic = await readTopic(config.hcsTopicId, 100_000);
      if (alreadyScored(topic, tag)) {
        console.log("Release and scores already on HCS");
      } else {
        const score = scoreMarket(topic, tag, after.outcome, { yes: after.yesPool, no: after.noPool });
        printScores(score);
        const seq = await publishScores(score, officialValue);
        console.log(`Release and scores written to HCS from #${seq}`);
      }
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
