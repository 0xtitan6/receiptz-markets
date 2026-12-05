import { AccountCreateTransaction, Hbar, PrivateKey } from "@hiero-ledger/sdk";
import { loadConfig, writeEnvValue } from "../config.js";
import { GAME_AGENTS, agentEnvNames, currentSeason } from "../game/agents.js";
import { hederaClient } from "../hedera/client.js";

/**
 * Create one Hedera testnet account per game agent, funded from the operator.
 *
 *   npm run create-agents [-- --hbar 10]
 *   npm run create-agents -- --new-season [--hbar 10]
 *
 * Keys are generated here and written only to .env (gitignored). Accounts that
 * already have an id in .env are skipped.
 *
 * --new-season starts the next season: the current AGENT_n_* accounts are kept as
 * S<season>_AGENT_n_* (so their open positions can still be redeemed), GAME_SEASON
 * goes up by one, and four new accounts get one starting bankroll each. Agents are
 * never topped up within a season.
 */
async function main(): Promise<void> {
  const index = process.argv.indexOf("--hbar");
  const hbar = index >= 0 ? Number(process.argv[index + 1]) : 10;
  if (!Number.isFinite(hbar) || hbar <= 0 || hbar > 50) throw new Error("--hbar must be in (0, 50]");

  const config = loadConfig();
  let season = currentSeason();
  if (process.argv.includes("--new-season")) {
    for (const agent of GAME_AGENTS) {
      const current = agentEnvNames(agent.index);
      const archived = agentEnvNames(agent.index, season);
      const id = (process.env[current.id] ?? "").trim();
      const key = (process.env[current.key] ?? "").trim();
      if (!id || !key) continue;
      writeEnvValue(archived.id, id);
      writeEnvValue(archived.key, key);
      writeEnvValue(current.id, "");
      writeEnvValue(current.key, "");
      console.log(`Season ${season} ${agent.name} ${id} kept as ${archived.id}`);
    }
    season += 1;
    writeEnvValue("GAME_SEASON", String(season));
    console.log(`Starting season ${season}`);
  }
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
        .setAccountMemo(`Receiptz Markets agent: ${agent.name}, season ${season}`)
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
