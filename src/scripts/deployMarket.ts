import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ContractCreateTransaction, ContractFunctionParameters, ContractId, Hbar } from "@hiero-ledger/sdk";
import {
  FIRST_PRINT_CLAUSE,
  NOVEMBER_2026_CPI,
  NOVEMBER_2026_CPI_RULE_SECONDARY,
} from "../contracts/november2026Cpi.js";
import { loadConfig, projectRoot, writeEnvValue } from "../config.js";
import { hederaClient } from "../hedera/client.js";
import { callMarket, hbarToTinybars, queryMarket, tinybarsToHbar } from "../hedera/trade.js";

/**
 * Testnet setup for the trade venue.
 *
 *   npm run deploy-market [-- --seed-price 0.5 --seed-hbar 10]
 *
 * 1. Deploys solidity/src/ParimutuelMarket.sol (unless MARKET_CONTRACT_ID is already set).
 * 2. Creates the November 2026 CPI market. Close is one minute before the release, like Kalshi.
 * 3. Seeds both pools from the operator so the market has an opening price.
 *    Default opening price is 0.5 (an uninformed line). The seed is the operator's own HBAR.
 * 4. Writes MARKET_CONTRACT_ID and MARKET_ID into .env.
 *
 * Testnet only: the client is Client.forTestnet().
 */
function flag(name: string, fallback: number): number {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = Number(process.argv[index + 1]);
  if (!Number.isFinite(value)) throw new Error(`--${name} needs a number`);
  return value;
}

function bytecode(): string {
  const path = resolve(projectRoot(), "solidity/out/ParimutuelMarket.sol/ParimutuelMarket.json");
  if (!existsSync(path)) throw new Error("No build output. Run forge build first.");
  const artifact = JSON.parse(readFileSync(path, "utf8")) as { bytecode?: { object?: string } };
  const object = artifact.bytecode?.object;
  if (!object) throw new Error(`No bytecode in ${path}`);
  return object.startsWith("0x") ? object.slice(2) : object;
}

async function main(): Promise<void> {
  const seedPrice = flag("seed-price", 0.5);
  const seedHbar = flag("seed-hbar", 10);
  if (seedPrice <= 0 || seedPrice >= 1) throw new Error("--seed-price must be in (0, 1)");
  if (seedHbar < 0) throw new Error("--seed-hbar must be zero or more");

  const config = loadConfig();
  const client = hederaClient(config);
  try {
    let contractId: ContractId;
    if (config.marketContractId) {
      contractId = ContractId.fromString(config.marketContractId);
      console.log(`Using MARKET_CONTRACT_ID ${contractId.toString()}`);
    } else {
      console.log("Deploying ParimutuelMarket to Hedera testnet...");
      // Initcode is ~4.5 KB, under the 6 KB transaction limit, so it goes inline (no file upload).
      const response = await new ContractCreateTransaction()
        .setBytecode(Buffer.from(bytecode(), "hex"))
        .setGas(3_000_000)
        .setMaxTransactionFee(new Hbar(100))
        .execute(client);
      const receipt = await response.getReceipt(client);
      if (receipt.status.toString() !== "SUCCESS" || !receipt.contractId) {
        throw new Error(`Deploy status ${receipt.status.toString()}`);
      }
      contractId = receipt.contractId;
      writeEnvValue("MARKET_CONTRACT_ID", contractId.toString());
      console.log(`Deployed ${contractId.toString()}  EVM 0x${contractId.toEvmAddress()}`);
    }

    const rule = NOVEMBER_2026_CPI;
    const closeTime = Math.floor(new Date(rule.releaseAt).getTime() / 1000) - 60;
    const rules = [rule.rawRule, NOVEMBER_2026_CPI_RULE_SECONDARY, FIRST_PRINT_CLAUSE].join(" ");
    const created = await callMarket(
      client,
      contractId,
      "createMarket",
      new ContractFunctionParameters().addString(rule.question).addString(rules).addUint64(closeTime),
    );
    const marketId = Number(created.uint256Result);
    if (!Number.isInteger(marketId) || marketId <= 0) throw new Error("createMarket returned no market id");
    writeEnvValue("MARKET_ID", String(marketId));
    console.log(`Created market ${marketId} (${created.transactionId})`);

    if (seedHbar > 0) {
      const yes = hbarToTinybars(seedHbar * seedPrice);
      const no = hbarToTinybars(seedHbar) - yes;
      await callMarket(client, contractId, "buy", new ContractFunctionParameters().addUint256(marketId).addBool(true), yes);
      await callMarket(client, contractId, "buy", new ContractFunctionParameters().addUint256(marketId).addBool(false), no);
      console.log(`Seeded YES ${tinybarsToHbar(yes)} HBAR, NO ${tinybarsToHbar(no)} HBAR`);
    }

    const state = await queryMarket(client, contractId, marketId);
    console.log(`Opening YES price ${(state.yesPrice * 100).toFixed(1)}%, closes ${state.closeTime.toISOString()}`);
    console.log(`HashScan https://hashscan.io/testnet/contract/${contractId.toString()}`);
    console.log("Wrote MARKET_CONTRACT_ID and MARKET_ID into .env");
  } finally {
    client.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
