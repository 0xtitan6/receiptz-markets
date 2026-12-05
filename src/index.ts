import { loadConfig, missingConfig } from "./config.js";
import { README_GATE_EXAMPLE, decideTrade, gateThreshold } from "./gate/tradeGate.js";
import { quarterKellySize } from "./gate/sizing.js";
import { canOpenTrade } from "./gate/timing.js";
import { brierScore } from "./scoring/scorer.js";

const POINTS = 100;

function points(probability: number): string {
  return `${(probability * POINTS).toFixed(1)} pt`;
}

function printGateExample(): void {
  const gate = gateThreshold(README_GATE_EXAMPLE);
  if (Math.abs(gate - 0.063) > 1e-12) {
    throw new Error(`README gate example drifted: got ${gate}, expected 0.063`);
  }

  const below = decideTrade(0.55, README_GATE_EXAMPLE);
  const above = decideTrade(0.58, README_GATE_EXAMPLE);
  const size =
    above.side === undefined
      ? 0
      : quarterKellySize(0.58, README_GATE_EXAMPLE.price, above.side);

  console.log("Trade gate (README example)");
  console.log(`  threshold ${points(gate)}  (price 0.50, 2% fee, 0.8 slippage, 0.5 margin, 4 jury spread)`);
  console.log(`  forecast 0.55 → ${below.action}  (|edge| ${points(Math.abs(below.edge))})`);
  console.log(`  forecast 0.58 → ${above.action}  (|edge| ${points(Math.abs(above.edge))}, quarter Kelly ${ (size * 100).toFixed(2) }% of bankroll)`);
  console.log("");
}

function printWindow(): void {
  const release = new Date("2026-01-09T13:30:00Z");
  const open = new Date(release.getTime() - 24 * 60 * 60 * 1000);
  const late = new Date(release.getTime() - 60 * 60 * 1000);
  console.log("Trade window");
  console.log(`  24h before release: ${canOpenTrade(open, release) ? "open" : "closed"}`);
  console.log(`  1h before release:  ${canOpenTrade(late, release) ? "open" : "closed"}`);
  console.log("");
}

function printBrier(): void {
  console.log("Brier");
  console.log(`  forecast 0.70, YES resolves: ${brierScore(0.7, 1).toFixed(2)}`);
  console.log(`  forecast 0.70, NO resolves:  ${brierScore(0.7, 0).toFixed(2)}`);
  console.log("");
}

function printLayout(): void {
  const steps = [
    "parser/resolution.ts     resolution rule → series, threshold, release, first print",
    "data/markets.ts          Kalshi and Polymarket prices (quotes only)",
    "data/bls.ts              BLS/DOL history, March–December 2020 dropped",
    "data/indicators.ts       jobless claims; Cleveland Fed nowcast for CPI",
    "prior/prior.ts           market price blended with the base rate",
    "jury/jury.ts             capped log-odds votes, median, no extremizing",
    "commit/committer.ts      glm-5.3-flash in a TEE; hashes only go to HCS",
    "gate/tradeGate.ts        edge vs fees, slippage, margin, disagreement",
    "gate/sizing.ts           quarter Kelly, 2% cap, sized on the fill",
    "gate/timing.ts           48h–2h window, hard stop 30 min before",
    "hedera/hcs.ts            receipt-checked audit log, including passes",
    "hedera/trade.ts          Mimir or a parimutuel; venue still open",
    "scoring/scorer.ts        first print, Brier; closing line value still open",
  ];
  console.log("Pipeline modules");
  for (const step of steps) console.log(`  ${step}`);
}

function main(): void {
  const missing = missingConfig(loadConfig());
  console.log("Receiptz Markets — skeleton");
  console.log("");
  printGateExample();
  printWindow();
  printBrier();
  printLayout();
  console.log("");
  if (missing.length > 0) {
    console.log(`Env still empty: ${missing.join(", ")}`);
    console.log("Copy .env.example to .env before wiring Hedera, NEAR AI, or BLS.");
  }
}

main();
