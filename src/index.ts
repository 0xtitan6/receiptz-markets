import {
  BANKROLL_HBAR,
  MARKET_WEIGHT,
  MIN_STAKE_HBAR,
  NOVEMBER_2026_CPI,
  RUN_GATE,
} from "./contracts/november2026Cpi.js";
import { loadConfig, missingConfig } from "./config.js";
import { README_GATE_EXAMPLE, gateThreshold } from "./gate/tradeGate.js";
import { windowStatus } from "./gate/timing.js";
import { COMMITTER_MODEL } from "./commit/committer.js";
import { JURY_MODELS } from "./jury/jury.js";
import { BASE_RATE_HALF_LIFE_MONTHS } from "./prior/prior.js";

function points(probability: number): string {
  return `${(probability * 100).toFixed(1)} pt`;
}

function main(): void {
  const gate = gateThreshold(README_GATE_EXAMPLE);
  if (Math.abs(gate - 0.063) > 1e-12) {
    throw new Error(`README gate example drifted: got ${gate}, expected 0.063`);
  }

  const config = loadConfig();
  const missing = missingConfig(config);
  const flags: Array<[string, boolean]> = [
    ["HEDERA_ACCOUNT_ID", config.hederaAccountId !== ""],
    ["HEDERA_PRIVATE_KEY", config.hederaPrivateKey !== ""],
    ["HCS_TOPIC_ID", config.hcsTopicId !== ""],
    ["NEAR_AI_API_KEY", config.nearAiApiKey !== ""],
    ["BLS_API_KEY", config.blsApiKey !== ""],
    ["MARKET_CONTRACT_ID", config.marketContractId !== ""],
    ["MARKET_ID", config.marketId !== ""],
  ];

  console.log("Receiptz Markets — confirm before the live run");
  console.log("");
  console.log("Contract");
  console.log(`  ${NOVEMBER_2026_CPI.kalshiTicker}`);
  console.log(`  ${NOVEMBER_2026_CPI.question}`);
  console.log(`  Release ${NOVEMBER_2026_CPI.releaseAt} (BLS, 8:30am ET)`);
  console.log(`  YES when one-decimal seasonally adjusted CPI-U MoM is above ${NOVEMBER_2026_CPI.threshold}`);
  console.log(`  History ${NOVEMBER_2026_CPI.blsSeriesId}, rounded to one decimal`);
  console.log("");
  console.log("Choices used by this run");
  console.log(`  Market weight ${MARKET_WEIGHT.toFixed(2)} on the price, the rest on the base rate`);
  console.log(`  Base-rate half-life ${BASE_RATE_HALF_LIFE_MONTHS} months, March–December 2020 dropped`);
  console.log("  Blend in log-odds");
  console.log("  Benchmark is the equal average of the Kalshi midpoint and the Polymarket buckets at -0.1% or higher");
  console.log("  Trade venue: our ParimutuelMarket on Hedera testnet, in HBAR. The gate uses its pool price");
  console.log(`  Jury: ${JURY_MODELS.join(", ")}`);
  console.log(`  Committer: ${COMMITTER_MODEL}, stream false`);
  console.log(
    `  Gate: fee ${(RUN_GATE.feeRate * 100).toFixed(0)}%, slippage ${points(RUN_GATE.slippage)}, margin ${points(RUN_GATE.safetyMargin)}, k=${RUN_GATE.k}`,
  );
  console.log(`  README example gate is still ${points(gate)}`);
  console.log(`  Sizing: quarter Kelly on a ${BANKROLL_HBAR} HBAR bankroll, capped at 2%, minimum ${MIN_STAKE_HBAR} HBAR`);
  console.log("  Order: forecast message to HCS, then the buy, then a trade message citing the forecast");
  console.log("  --demo bypasses the trade window for one trade, and marks every message demo: true");
  const release = new Date(NOVEMBER_2026_CPI.releaseAt);
  const opens = new Date(release.getTime() - 48 * 60 * 60 * 1000);
  const opensAt = opens.toLocaleString("en-US", {
    timeZone: "America/New_York",
    dateStyle: "full",
    timeStyle: "short",
  });
  console.log(`  Trade window is ${windowStatus(new Date(), release)} right now. It opens ${opensAt} ET.`);
  console.log("");
  console.log("Env (.env at the repo root; values are not printed)");
  for (const [name, present] of flags) {
    console.log(`  ${name} ${present ? "set" : "missing"}`);
  }
  console.log("");
  if (missing.includes("HCS_TOPIC_ID")) {
    console.log("Next: npm run create-topic, then npm run deploy-market");
    console.log("Then, after you confirm this sheet: npm run forecast");
  } else if (missing.includes("MARKET_CONTRACT_ID") || missing.includes("MARKET_ID")) {
    console.log("Next: npm run deploy-market");
    console.log("Then, after you confirm this sheet: npm run forecast");
  } else if (missing.length > 0) {
    console.log(`Still missing ${missing.join(", ")}`);
  } else {
    console.log("Next, after you confirm this sheet: npm run forecast");
  }
  console.log("This command does not call the network.");
}

main();
