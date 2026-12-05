import { AccountCreateTransaction, Hbar, PrivateKey } from "@hiero-ledger/sdk";
import { loadConfig, writeEnvValue } from "../config.js";
import { GAME_AGENTS, agentEnvNames } from "../game/agents.js";
import { hederaClient } from "../hedera/client.js";

/**
 * Create one Hedera testnet account per game agent, funded from the operator.
 *
 *   npm run create-agents [-- --hbar 10]
 *
 * Keys are generated here and written only to .env (gitignored). Accounts that
 * already have an id in .env are skipped.
 */
async function main(): Promise<void> {
  const index = process.argv.indexOf("--hbar");
  const hbar = index >= 0 ? Number(process.argv[index + 1]) : 10;
  if (!Number.isFinite(hbar) || hbar <= 0 || hbar > 50) throw new Error("--hbar must be in (0, 50]");

  const config = loadConfig();
  const client = hederaClient(config);
  try {
    for (const agent of GAME_AGENTS) {
      const names = agentEnvNames(agent.index);
      if ((process.env[names.id] ?? "").trim()) {
        console.log(`${agent.name}: already ${process.env[names.id]}`);
        continue;
      }
      const key = PrivateKey.generateECDSA();
      const response = await new AccountCreateTransaction()
        .setKeyWithoutAlias(key.publicKey)
        .setInitialBalance(new Hbar(hbar))
        .setAccountMemo(`Receiptz Markets agent: ${agent.name}`)
        .execute(client);
      const receipt = await response.getReceipt(client);
      if (receipt.status.toString() !== "SUCCESS" || !receipt.accountId) {
        throw new Error(`${agent.name}: account create status ${receipt.status.toString()}`);
      }
      writeEnvValue(names.id, receipt.accountId.toString());
      writeEnvValue(names.key, key.toStringDer());
      console.log(`${agent.name} (${agent.model}): ${receipt.accountId.toString()} funded with ${hbar} HBAR`);
    }
    console.log("Agent ids and keys are in .env");
  } finally {
    client.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
