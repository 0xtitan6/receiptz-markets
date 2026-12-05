import {
  FIRST_PRINT_CLAUSE,
  MARKET_WEIGHT,
  NOVEMBER_2026_CPI,
  NOVEMBER_2026_CPI_RULE_SECONDARY,
} from "../contracts/november2026Cpi.js";
import {
  JANUARY_2027_FED,
  JANUARY_2027_FED_DECEMBER_KALSHI,
  JANUARY_2027_FED_NO_SLUGS,
  JANUARY_2027_FED_RULE_SECONDARY,
} from "../contracts/january2027Fed.js";
import { fetchHistory } from "../data/bls.js";
import { fetchLeadingIndicators } from "../data/indicators.js";
import { fetchConsensusPrice, fetchKalshiMidpoint } from "../data/markets.js";
import { eventFor } from "../parser/resolution.js";
import { computePrior } from "../prior/prior.js";
import type { Resolution } from "../types.js";
import { NOVEMBER_2026_CPI_NO_SLUGS } from "./polymarket.js";

/**
 * A market the agent game can play. Evidence is split into two sections so the
 * agents' lenses (history vs forward-looking) work for any market.
 */
export interface GameMarket {
  key: "cpi" | "fed";
  rule: Resolution;
  /** Full rules text stored on chain by deploy-market. */
  onChainRules: string;
  /** .env variable holding this market's id inside ParimutuelMarket. */
  marketIdEnv: string;
  polymarketNoSlugs: string[];
  loadEvidence(): Promise<{ history: string[]; forward: string[] }>;
}

async function fredLatest(series: string, count: number): Promise<Array<{ date: string; value: number }>> {
  const response = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${series}`, {
    headers: { "User-Agent": "receiptz-markets/0.1" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`FRED ${response.status} for ${series}`);
  const rows = (await response.text())
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => {
      const [date, raw] = line.split(",");
      // Empty cells are gaps (e.g. October 2025, during the shutdown); Number("") would be 0.
      return { date: date ?? "", value: raw && raw.trim() !== "" && raw.trim() !== "." ? Number(raw) : Number.NaN };
    })
    .filter((row) => row.date && Number.isFinite(row.value));
  return rows.slice(-count);
}

export const CPI_GAME: GameMarket = {
  key: "cpi",
  rule: NOVEMBER_2026_CPI,
  onChainRules: [NOVEMBER_2026_CPI.rawRule, NOVEMBER_2026_CPI_RULE_SECONDARY, FIRST_PRINT_CLAUSE].join(" "),
  marketIdEnv: "MARKET_ID",
  polymarketNoSlugs: NOVEMBER_2026_CPI_NO_SLUGS,
  async loadEvidence() {
    const rule = NOVEMBER_2026_CPI;
    const [history, indicators, consensus] = await Promise.all([
      fetchHistory(rule),
      fetchLeadingIndicators(rule),
      fetchConsensusPrice(rule),
    ]);
    const prior = computePrior(rule, {
      marketPrice: consensus.price,
      history,
      marketWeight: MARKET_WEIGHT,
      event: eventFor(rule),
    });
    return {
      history: [
        `BLS base rate of YES (share of past monthly prints above -0.2%, 24-month half-life, 2020 excluded): ${prior.baseRate.toFixed(3)}. Treat this as a fact.`,
      ],
      forward: [
        indicators.cpiNowcast === undefined
          ? "Cleveland Fed CPI nowcast: unavailable"
          : `Cleveland Fed nowcast of November CPI, month-over-month percent: ${indicators.cpiNowcast.toFixed(3)}`,
      ],
    };
  },
};

export const FED_GAME: GameMarket = {
  key: "fed",
  rule: JANUARY_2027_FED,
  onChainRules: [JANUARY_2027_FED.rawRule, JANUARY_2027_FED_RULE_SECONDARY].join(" "),
  marketIdEnv: "MARKET_ID_FED",
  polymarketNoSlugs: JANUARY_2027_FED_NO_SLUGS,
  async loadEvidence() {
    const [upper, lower, unrate, cpi, december] = await Promise.all([
      fredLatest("DFEDTARU", 1),
      fredLatest("DFEDTARL", 1),
      fredLatest("UNRATE", 4),
      fredLatest("CPIAUCSL", 30),
      fetchKalshiMidpoint(JANUARY_2027_FED_DECEMBER_KALSHI).catch(() => undefined),
    ]);
    const lines: string[] = [];
    if (upper[0] && lower[0]) {
      lines.push(`Fed funds target range today (FRED, ${upper[0].date}): ${lower[0].value.toFixed(2)}%-${upper[0].value.toFixed(2)}%.`);
    }
    if (unrate.length > 0) {
      lines.push(`Unemployment rate, last ${unrate.length} months (FRED UNRATE): ${unrate.map((row) => `${row.date.slice(0, 7)} ${row.value}%`).join(", ")}.`);
    }
    // Latest month whose value from 12 months earlier also exists.
    const byMonth = new Map(cpi.map((row) => [row.date.slice(0, 7), row.value]));
    for (let i = cpi.length - 1; i >= 0; i -= 1) {
      const row = cpi[i]!;
      const year = Number(row.date.slice(0, 4));
      const base = byMonth.get(`${year - 1}${row.date.slice(4, 7)}`);
      if (base && base > 0) {
        lines.push(`CPI inflation, year over year to ${row.date.slice(0, 7)} (FRED CPIAUCSL): ${((row.value / base - 1) * 100).toFixed(2)}%.`);
        break;
      }
    }
    return {
      history: lines,
      forward: [
        december === undefined
          ? "Kalshi price for a 25 bp hike at the Dec 9, 2026 meeting: unavailable"
          : `Kalshi price for a 25 bp hike at the Dec 9, 2026 meeting (one meeting earlier): ${december.toFixed(3)}. A January hike would be a second hike in a row.`,
      ],
    };
  },
};

export const GAME_MARKETS: Record<GameMarket["key"], GameMarket> = { cpi: CPI_GAME, fed: FED_GAME };

export function gameMarketFromArgs(argv: string[] = process.argv): GameMarket {
  const index = argv.indexOf("--market");
  const key = index >= 0 ? argv[index + 1] : "cpi";
  const market = GAME_MARKETS[key as GameMarket["key"]];
  if (!market) throw new Error(`--market must be one of: ${Object.keys(GAME_MARKETS).join(", ")}`);
  return market;
}
