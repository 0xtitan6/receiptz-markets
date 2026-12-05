import { MARKET_WEIGHT, NOVEMBER_2026_CPI_RULE, RUN_GATE, RUN_VENUE } from "./contracts/november2026Cpi.js";
import { runPreRelease } from "./pipeline.js";

async function main(): Promise<void> {
  const result = await runPreRelease({
    rawRule: NOVEMBER_2026_CPI_RULE,
    marketWeight: MARKET_WEIGHT,
    gate: RUN_GATE,
    venue: RUN_VENUE,
  });
  console.log("");
  console.log(`${result.rule.kalshiTicker}  ${result.decision.action}`);
  for (const quote of result.consensus.quotes) {
    console.log(`  ${quote.venue} ${(quote.price * 100).toFixed(1)}%`);
  }
  console.log(`  consensus ${(result.consensus.price * 100).toFixed(1)}%`);
  console.log(`  request ${result.attestation.requestHash}`);
  console.log(`  response ${result.attestation.responseHash}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
