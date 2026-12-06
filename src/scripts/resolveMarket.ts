import { ContractFunctionParameters, ContractId } from "@hiero-ledger/sdk";
import { errorText, loadConfig } from "../config.js";
import { hederaClient } from "../hedera/client.js";
import { callMarket, queryMarket, tinybarsToHbar } from "../hedera/trade.js";
import { loadAgentAccounts, loadPastSeasonAccounts } from "../game/agents.js";
import { gameMarketFromArgs } from "../game/markets.js";

/**
 * Owner resolves the market after the close, then the operator redeems.
 *
 *   npm run resolve-market -- yes|no|void [--market cpi|fed|payrolls|unemployment|corecpi|gdp|corepce]
 *
 * Resolve from the BLS first print only (see the rules string stored on chain).
 */
const OUTCOME_CODES = { yes: 1, no: 2, void: 3 } as const;

async function main(): Promise<void> {
  const arg = (process.argv[2] ?? "").toLowerCase();
  if (!(arg in OUTCOME_CODES)) throw new Error("Usage: npm run resolve-market -- yes|no|void");
  const code = OUTCOME_CODES[arg as keyof typeof OUTCOME_CODES];

  const config = loadConfig();
  const market = gameMarketFromArgs();
  const marketIdRaw = (process.env[market.marketIdEnv] ?? "").trim();
  if (!config.marketContractId || !marketIdRaw) throw new Error(`MARKET_CONTRACT_ID and ${market.marketIdEnv} are required`);
  const contractId = ContractId.fromString(config.marketContractId);
  const marketId = Number(marketIdRaw);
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
    await redeemFor("operator", client, contractId, marketId);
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
      await redeemFor(`${agent.name} ${agent.accountId}`, agentClient, contractId, marketId);
    } finally {
      agentClient.close();
    }
  }
}

async function redeemFor(
  label: string,
  client: ReturnType<typeof hederaClient>,
  contractId: ContractId,
  marketId: number,
): Promise<void> {
  try {
    const redeemed = await callMarket(client, contractId, "redeem", new ContractFunctionParameters().addUint256(marketId));
    console.log(`${label}: redeemed ${tinybarsToHbar(redeemed.uint256Result)} HBAR (${redeemed.transactionId})`);
  } catch (error) {
    console.log(`${label}: nothing redeemed (${error instanceof Error ? error.message : String(error)})`);
  }
}

main().catch((error: unknown) => {
  console.error(errorText(error));
  process.exit(1);
});
