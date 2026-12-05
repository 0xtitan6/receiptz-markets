import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ContractId } from "@hiero-ledger/sdk";
import { loadConfig, projectRoot } from "../config.js";

/**
 * Verify the deployed ParimutuelMarket on HashScan (Sourcify, Hedera testnet chain 296).
 *
 *   npm run verify-market
 *
 * Sends the compiler metadata and the source file. The build in solidity/out must
 * be the one that was deployed (forge build with the repo's foundry.toml).
 */
// HashScan's verifier (server-verify.hashscan.io) now redirects to the main Sourcify server, which HashScan reads.
const SOURCIFY = "https://sourcify.dev/server";
const SOURCE = "solidity/src/ParimutuelMarket.sol";

async function main(): Promise<void> {
  const config = loadConfig();
  if (!config.marketContractId) throw new Error("MARKET_CONTRACT_ID is empty. Run npm run deploy-market first.");
  const address = `0x${ContractId.fromString(config.marketContractId).toEvmAddress()}`;
  const root = projectRoot();
  const artifact = JSON.parse(
    readFileSync(resolve(root, "solidity/out/ParimutuelMarket.sol/ParimutuelMarket.json"), "utf8"),
  ) as { rawMetadata?: string };
  if (!artifact.rawMetadata) throw new Error("Build output has no metadata. Run forge build.");

  const response = await fetch(`${SOURCIFY}/v2/verify/metadata/296/${address}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      metadata: JSON.parse(artifact.rawMetadata) as unknown,
      sources: { [SOURCE]: readFileSync(resolve(root, SOURCE), "utf8") },
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await response.text();
  if (response.status === 409) {
    console.log("Already verified.");
  } else {
    if (!response.ok) throw new Error(`Sourcify ${response.status}: ${text.slice(0, 400)}`);
    const { verificationId } = JSON.parse(text) as { verificationId?: string };
    if (!verificationId) throw new Error(`Sourcify returned no verificationId: ${text.slice(0, 400)}`);
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await new Promise((done) => setTimeout(done, 2000));
      const job = (await (await fetch(`${SOURCIFY}/v2/verify/${verificationId}`)).json()) as {
        isJobCompleted?: boolean;
        contract?: { match?: string | null; creationMatch?: string | null; runtimeMatch?: string | null };
        error?: { customCode?: string; message?: string };
      };
      if (!job.isJobCompleted) continue;
      if (job.error) throw new Error(`Sourcify: ${job.error.customCode ?? ""} ${job.error.message ?? ""}`);
      console.log(`Verified: match ${job.contract?.match}, runtime ${job.contract?.runtimeMatch}, creation ${job.contract?.creationMatch}`);
      break;
    }
  }
  console.log(`https://hashscan.io/testnet/contract/${config.marketContractId}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
