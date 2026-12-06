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
import {
  DECEMBER_2026_PAYROLLS,
  DECEMBER_2026_PAYROLLS_NO_SLUGS,
  DECEMBER_2026_PAYROLLS_RULE_SECONDARY,
  DECEMBER_2026_UNEMPLOYMENT,
  DECEMBER_2026_UNEMPLOYMENT_NO_SLUGS,
  DECEMBER_2026_UNEMPLOYMENT_RULE_SECONDARY,
} from "../contracts/december2026Jobs.js";
import {
  NOVEMBER_2026_CORE_CPI,
  NOVEMBER_2026_CORE_CPI_NO_SLUGS,
  NOVEMBER_2026_CORE_CPI_RULE_SECONDARY,
  Q4_2026_GDP,
  Q4_2026_GDP_NO_SLUGS,
  Q4_2026_GDP_RULE_SECONDARY,
} from "../contracts/coreCpiAndGdp.js";
import {
  NOVEMBER_2026_CORE_PCE,
  NOVEMBER_2026_CORE_PCE_NO_SLUGS,
  NOVEMBER_2026_CORE_PCE_RULE_SECONDARY,
} from "../contracts/november2026CorePce.js";
import { fetchHistory } from "../data/bls.js";
import { fetchClevelandNowcast, fetchLeadingIndicators } from "../data/indicators.js";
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
  key: "cpi" | "fed" | "payrolls" | "unemployment" | "corecpi" | "gdp" | "corepce";
  rule: Resolution;
  /** Full rules text stored on chain by deploy-market. */
  onChainRules: string;
  /** .env variable holding this market's id inside ParimutuelMarket. */
  marketIdEnv: string;
  polymarketNoSlugs: string[];
  loadEvidence(): Promise<{ history: string[]; forward: string[] }>;
}

/** Parse a FRED graph CSV. Empty or "." cells are gaps (e.g. October 2025, during the shutdown) and are dropped. */
export function parseFredCsv(csv: string): Array<{ date: string; value: number }> {
  return csv
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => {
      const [date, raw] = line.split(",");
      const cell = (raw ?? "").trim();
      // Number("") would be 0, so gaps must be caught before converting.
      return { date: (date ?? "").trim(), value: cell !== "" && cell !== "." ? Number(cell) : Number.NaN };
    })
    .filter((row) => row.date && Number.isFinite(row.value));
}

/** Year-over-year change for the latest month whose value 12 months earlier also exists. */
export function cpiYearOverYear(rows: Array<{ date: string; value: number }>): { month: string; percent: number } | undefined {
  const byMonth = new Map(rows.map((row) => [row.date.slice(0, 7), row.value]));
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i]!;
    const year = Number(row.date.slice(0, 4));
    const base = byMonth.get(`${year - 1}${row.date.slice(4, 7)}`);
    if (base !== undefined && base > 0) return { month: row.date.slice(0, 7), percent: (row.value / base - 1) * 100 };
  }
  return undefined;
}

async function fredLatest(series: string, count: number): Promise<Array<{ date: string; value: number }>> {
  const response = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${series}`, {
    headers: { "User-Agent": "receiptz-markets/0.1" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`FRED ${response.status} for ${series}`);
  return parseFredCsv(await response.text()).slice(-count);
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
    const yoy = cpiYearOverYear(cpi);
    if (yoy) lines.push(`CPI inflation, year over year to ${yoy.month} (FRED CPIAUCSL): ${yoy.percent.toFixed(2)}%.`);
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

/** Share of the last `months` values strictly above the threshold. */
function shareAbove(values: number[], threshold: number): string {
  const above = values.filter((value) => value > threshold).length;
  return `${above} of ${values.length}`;
}

async function laborForward(otherTicker: string, otherLabel: string): Promise<string[]> {
  const [claims, other] = await Promise.all([
    fredLatest("ICSA", 4),
    fetchKalshiMidpoint(otherTicker).catch(() => undefined),
  ]);
  const lines: string[] = [];
  if (claims.length > 0) {
    lines.push(`Initial jobless claims, last ${claims.length} weeks (FRED ICSA): ${claims.map((row) => `${row.date} ${Math.round(row.value / 1000)}k`).join(", ")}.`);
  }
  lines.push(other === undefined ? `Kalshi ${otherLabel}: unavailable` : `Kalshi price for ${otherLabel} (same report): ${other.toFixed(3)}.`);
  return lines;
}

export const PAYROLLS_GAME: GameMarket = {
  key: "payrolls",
  rule: DECEMBER_2026_PAYROLLS,
  onChainRules: [DECEMBER_2026_PAYROLLS.rawRule, DECEMBER_2026_PAYROLLS_RULE_SECONDARY].join(" "),
  marketIdEnv: "MARKET_ID_PAYROLLS",
  polymarketNoSlugs: DECEMBER_2026_PAYROLLS_NO_SLUGS,
  async loadEvidence() {
    const [levels, forward] = await Promise.all([
      fredLatest("PAYEMS", 25),
      laborForward("KXU3-26DEC-T4.0", "unemployment above 4.0% in December"),
    ]);
    // PAYEMS is in thousands; monthly change = level minus the month before (as revised today, not first prints).
    const changes = levels.slice(1).map((row, i) => ({ month: row.date.slice(0, 7), jobs: Math.round(row.value - levels[i]!.value) }));
    const history: string[] = [];
    if (changes.length > 0) {
      history.push(`Monthly payroll change, thousands, last 6 months (FRED PAYEMS, current vintage, not first prints): ${changes.slice(-6).map((c) => `${c.month} ${c.jobs}k`).join(", ")}.`);
      history.push(`Months above +75k in the last ${changes.length}: ${shareAbove(changes.map((c) => c.jobs), 75)}.`);
    }
    return { history, forward };
  },
};

export const UNEMPLOYMENT_GAME: GameMarket = {
  key: "unemployment",
  rule: DECEMBER_2026_UNEMPLOYMENT,
  onChainRules: [DECEMBER_2026_UNEMPLOYMENT.rawRule, DECEMBER_2026_UNEMPLOYMENT_RULE_SECONDARY].join(" "),
  marketIdEnv: "MARKET_ID_UNEMPLOYMENT",
  polymarketNoSlugs: DECEMBER_2026_UNEMPLOYMENT_NO_SLUGS,
  async loadEvidence() {
    const [unrate, forward] = await Promise.all([
      fredLatest("UNRATE", 24),
      laborForward("KXPAYROLLS-26DEC-T75000", "more than 75k jobs added in December"),
    ]);
    const history: string[] = [];
    if (unrate.length > 0) {
      history.push(`Unemployment rate, last 6 months (FRED UNRATE): ${unrate.slice(-6).map((row) => `${row.date.slice(0, 7)} ${row.value}%`).join(", ")}.`);
      history.push(`Months above 4.0% in the last ${unrate.length}: ${shareAbove(unrate.map((row) => row.value), 4.0)}.`);
    }
    return { history, forward };
  },
};

/** Month-over-month percent changes from an index series, rounded to one decimal like BLS. */
export function monthlyChanges(rows: Array<{ date: string; value: number }>): Array<{ month: string; change: number }> {
  return rows.slice(1).map((row, i) => {
    const raw = (row.value / rows[i]!.value - 1) * 100;
    // The epsilon keeps float error (0.2499999…) from rounding an exact half the wrong way.
    return { month: row.date.slice(0, 7), change: (Math.sign(raw) * Math.round(Math.abs(raw) * 10 + 1e-9)) / 10 };
  });
}

export const CORE_CPI_GAME: GameMarket = {
  key: "corecpi",
  rule: NOVEMBER_2026_CORE_CPI,
  onChainRules: [NOVEMBER_2026_CORE_CPI.rawRule, NOVEMBER_2026_CORE_CPI_RULE_SECONDARY].join(" "),
  marketIdEnv: "MARKET_ID_CORE_CPI",
  polymarketNoSlugs: NOVEMBER_2026_CORE_CPI_NO_SLUGS,
  async loadEvidence() {
    const [index, nowcast, headline] = await Promise.all([
      fredLatest("CPILFESL", 25),
      fetchClevelandNowcast("2026-11", "Core CPI Inflation").catch(() => undefined),
      fetchKalshiMidpoint("KXCPI-26NOV-T-0.2").catch(() => undefined),
    ]);
    const changes = monthlyChanges(index);
    const history: string[] = [];
    if (changes.length > 0) {
      history.push(`Core CPI month over month, last 6 months (FRED CPILFESL, current vintage, rounded to 0.1): ${changes.slice(-6).map((c) => `${c.month} ${c.change}%`).join(", ")}.`);
      history.push(`Months above 0.2% in the last ${changes.length}: ${shareAbove(changes.map((c) => c.change), 0.2)}.`);
    }
    return {
      history,
      forward: [
        nowcast === undefined
          ? "Cleveland Fed core CPI nowcast for November: unavailable"
          : `Cleveland Fed nowcast of November core CPI, month over month: ${nowcast.toFixed(3)}%.`,
        headline === undefined
          ? "Kalshi headline CPI (same report): unavailable"
          : `Kalshi price that November headline CPI rises more than -0.2% (same report): ${headline.toFixed(3)}.`,
      ],
    };
  },
};

/** "2026-07-01" -> "2026 Q3". */
export function quarterLabel(date: string): string {
  return `${date.slice(0, 4)} Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;
}

export const GDP_GAME: GameMarket = {
  key: "gdp",
  rule: Q4_2026_GDP,
  onChainRules: [Q4_2026_GDP.rawRule, Q4_2026_GDP_RULE_SECONDARY].join(" "),
  marketIdEnv: "MARKET_ID_GDP",
  polymarketNoSlugs: Q4_2026_GDP_NO_SLUGS,
  async loadEvidence() {
    const [growth, gdpNow, lower] = await Promise.all([
      fredLatest("A191RL1Q225SBEA", 12),
      fredLatest("GDPNOW", 1),
      fetchKalshiMidpoint("KXGDP-27JAN28-T2.5").catch(() => undefined),
    ]);
    const history: string[] = [];
    if (growth.length > 0) {
      history.push(`Real GDP growth, annualized, last 6 quarters (FRED A191RL1Q225SBEA, current vintage): ${growth.slice(-6).map((r) => `${quarterLabel(r.date)} ${r.value}%`).join(", ")}.`);
      history.push(`Quarters above 3.0% in the last ${growth.length}: ${shareAbove(growth.map((r) => r.value), 3.0)}.`);
    }
    const forward: string[] = [];
    const now = gdpNow[0];
    forward.push(now ? `Atlanta Fed GDPNow estimate for ${quarterLabel(now.date)} (FRED GDPNOW): ${now.value.toFixed(2)}%.` : "Atlanta Fed GDPNow: unavailable");
    forward.push(lower === undefined ? "Kalshi Q4 GDP above 2.5%: unavailable" : `Kalshi price for Q4 GDP above 2.5% (same release): ${lower.toFixed(3)}.`);
    forward.push("Venue note: a print of exactly 3.0% resolves NO here and on Kalshi, but Polymarket counts it in its 3.0-3.5% bucket, so Polymarket's YES price includes that case.");
    return { history, forward };
  },
};

export const CORE_PCE_GAME: GameMarket = {
  key: "corepce",
  rule: NOVEMBER_2026_CORE_PCE,
  onChainRules: [NOVEMBER_2026_CORE_PCE.rawRule, NOVEMBER_2026_CORE_PCE_RULE_SECONDARY].join(" "),
  marketIdEnv: "MARKET_ID_CORE_PCE",
  polymarketNoSlugs: NOVEMBER_2026_CORE_PCE_NO_SLUGS,
  async loadEvidence() {
    const [index, nowcast, coreCpi] = await Promise.all([
      fredLatest("PCEPILFE", 25),
      fetchClevelandNowcast("2026-11", "Core PCE Inflation").catch(() => undefined),
      fetchKalshiMidpoint("KXCPICORE-26NOV-T0.2").catch(() => undefined),
    ]);
    const changes = monthlyChanges(index);
    const history: string[] = [];
    if (changes.length > 0) {
      history.push(`Core PCE prices month over month, last 6 months (FRED PCEPILFE, current vintage, rounded to 0.1): ${changes.slice(-6).map((c) => `${c.month} ${c.change}%`).join(", ")}.`);
      history.push(`Months above 0.2% in the last ${changes.length}: ${shareAbove(changes.map((c) => c.change), 0.2)}.`);
    }
    return {
      history,
      forward: [
        nowcast === undefined
          ? "Cleveland Fed core PCE nowcast for November: unavailable"
          : `Cleveland Fed nowcast of November core PCE, month over month: ${nowcast.toFixed(3)}%.`,
        coreCpi === undefined
          ? "Kalshi November core CPI above 0.2%: unavailable"
          : `Kalshi price that November core CPI rises more than 0.2% (released Dec 10, before PCE; core PCE reuses many CPI components): ${coreCpi.toFixed(3)}.`,
      ],
    };
  },
};

export const GAME_MARKETS: Record<GameMarket["key"], GameMarket> = {
  corepce: CORE_PCE_GAME,
  corecpi: CORE_CPI_GAME,
  gdp: GDP_GAME,
  cpi: CPI_GAME,
  fed: FED_GAME,
  payrolls: PAYROLLS_GAME,
  unemployment: UNEMPLOYMENT_GAME,
};

export function gameMarketFromArgs(argv: string[] = process.argv): GameMarket {
  const index = argv.indexOf("--market");
  const key = index >= 0 ? argv[index + 1] : "cpi";
  const market = GAME_MARKETS[key as GameMarket["key"]];
  if (!market) throw new Error(`--market must be one of: ${Object.keys(GAME_MARKETS).join(", ")}`);
  return market;
}
