import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CORE_CPI_GAME, CORE_PCE_GAME, GAME_MARKETS, GDP_GAME, cpiYearOverYear, monthlyChanges, parseFredCsv, quarterLabel } from "../src/game/markets.js";
import { proposeOrder, type Bucket } from "../src/game/polymarket.js";
import { fetchClevelandNowcast } from "../src/data/indicators.js";
import { asProbability, parseJsonObject } from "../src/json.js";

describe("parseFredCsv", () => {
  it("drops empty and '.' cells instead of reading them as 0", () => {
    const rows = parseFredCsv("observation_date,CPIAUCSL\n2025-09-01,324.1\n2025-10-01,\n2025-11-01,.\n2025-12-01,325.0\n");
    assert.deepEqual(rows.map((r) => r.date), ["2025-09-01", "2025-12-01"]);
    assert.ok(rows.every((r) => r.value > 0));
  });
  it("handles a trailing carriage return", () => {
    assert.equal(parseFredCsv("d,v\r\n2026-01-01,4.1\r\n")[0]?.value, 4.1);
  });
});

describe("cpiYearOverYear", () => {
  it("uses the latest month with a value 12 months earlier (the shutdown gap case)", () => {
    // October 2025 is missing, so October 2026 has no base and September 2026 is used.
    const rows = [
      { date: "2025-09-01", value: 100 },
      { date: "2025-11-01", value: 101 },
      { date: "2026-09-01", value: 103.72 },
      { date: "2026-10-01", value: 104 },
    ];
    const yoy = cpiYearOverYear(rows);
    assert.equal(yoy?.month, "2026-09");
    assert.ok(Math.abs((yoy?.percent ?? 0) - 3.72) < 1e-9);
    assert.ok(Number.isFinite(yoy?.percent));
  });
  it("returns undefined with under a year of data", () => {
    assert.equal(cpiYearOverYear([{ date: "2026-01-01", value: 1 }]), undefined);
  });
});

describe("parseJsonObject (LLM replies)", () => {
  it("reads plain JSON, fenced JSON and JSON with chatter around it", () => {
    assert.equal(parseJsonObject('{"probability": 0.6}').probability, 0.6);
    assert.equal(parseJsonObject('```json\n{"probability": 0.6}\n```').probability, 0.6);
    assert.equal(parseJsonObject('Sure! {"probability": 0.6, "reasoning": "x"} Hope that helps').probability, 0.6);
  });
  it("throws on no JSON, broken JSON or an array", () => {
    assert.throws(() => parseJsonObject("I think 60%"));
    assert.throws(() => parseJsonObject('{"probability": }'));
    assert.throws(() => parseJsonObject("[1, 2]"));
  });
  it("asProbability accepts numbers and numeric strings strictly inside (0, 1)", () => {
    assert.equal(asProbability("0.25"), 0.25);
    assert.throws(() => asProbability(0));
    assert.throws(() => asProbability(1));
    assert.throws(() => asProbability("sixty"));
  });
});

describe("proposeOrder (Polymarket proposal, never placed)", () => {
  const buckets = new Map<string, Bucket>([
    ["a", { slug: "a", price: 0.3 }],
    ["b", { slug: "b", price: 0.1 }],
    ["c", { slug: "c", price: 0.005 }],
    ["d", { slug: "d", price: 0.6 }],
  ]);
  it("splits the order across the side's buckets in proportion to price", () => {
    const order = proposeOrder("yes", buckets, ["a", "b"], ["d"], 4);
    assert.equal(order.sidePrice, 0.4);
    assert.deepEqual(order.legs.map((l) => [l.slug, l.usdc]), [["a", 3], ["b", 1]]);
  });
  it("prices the side on every bucket but only buys buckets of 1 cent or more", () => {
    const order = proposeOrder("yes", buckets, ["a", "c"], ["d"], 2);
    assert.ok(Math.abs(order.sidePrice - 0.305) < 1e-12); // the 0.5-cent bucket still counts in the price
    assert.deepEqual(order.legs.map((l) => [l.slug, l.usdc]), [["a", 2]]);
  });
  it("throws when a bucket is missing, like the consensus price does", () => {
    assert.throws(() => proposeOrder("yes", buckets, ["a", "zzz"], ["d"], 2), /missing/);
  });
  it("throws when the side has nothing to buy", () => {
    assert.throws(() => proposeOrder("no", buckets, ["a"], ["c"], 2));
  });
});

describe("core CPI and GDP evidence helpers", () => {
  it("monthlyChanges rounds to one decimal like BLS, halves away from zero", () => {
    const rows = [
      { date: "2026-08-01", value: 100 },
      { date: "2026-09-01", value: 100.25 }, // +0.25% -> 0.3
      { date: "2026-10-01", value: 100.4 }, // +0.1496% -> 0.1
    ];
    assert.deepEqual(monthlyChanges(rows), [
      { month: "2026-09", change: 0.3 },
      { month: "2026-10", change: 0.1 },
    ]);
  });
  it("quarterLabel names FRED quarter-start dates", () => {
    assert.equal(quarterLabel("2026-01-01"), "2026 Q1");
    assert.equal(quarterLabel("2026-07-01"), "2026 Q3");
    assert.equal(quarterLabel("2026-10-01"), "2026 Q4");
  });
});

describe("core PCE market definition", () => {
  it("splits Polymarket's seven buckets into YES above 0.2% and NO at or below", () => {
    const yes = CORE_PCE_GAME.rule.polymarketYesSlugs;
    const no = CORE_PCE_GAME.polymarketNoSlugs;
    assert.equal(new Set([...yes, ...no]).size, 7);
    assert.ok(yes.every((slug) => !/0pt[0-2]-|0pt[0-2]$/.test(slug.replace("-in-november", ""))));
    assert.ok(no.some((slug) => slug.includes("0pt2")));
  });
  it("closes before the Dec 23 BEA release and is wired to its own market id", () => {
    assert.equal(GAME_MARKETS.corepce, CORE_PCE_GAME);
    assert.equal(CORE_PCE_GAME.marketIdEnv, "MARKET_ID_CORE_PCE");
    assert.equal(CORE_PCE_GAME.rule.releaseAt, "2026-12-23T13:30:00.000Z");
    assert.ok(CORE_PCE_GAME.onChainRules.includes("Exactly 0.2% resolves No"));
  });
});

describe("core CPI and GDP bucket mappings", () => {
  it("core CPI: 0.3% and up is YES, 0.2% and below is NO, seven buckets", () => {
    const yes = CORE_CPI_GAME.rule.polymarketYesSlugs;
    const no = CORE_CPI_GAME.polymarketNoSlugs;
    assert.equal(new Set([...yes, ...no]).size, 7);
    assert.ok(no.some((slug) => slug.endsWith("0pt2")) && !yes.some((slug) => slug.endsWith("0pt2")));
  });
  it("GDP: keeps Polymarket's 3.0-3.5% bucket on YES and tells the agents about the 3.0% tie", () => {
    const yes = GDP_GAME.rule.polymarketYesSlugs;
    const no = GDP_GAME.polymarketNoSlugs;
    assert.equal(new Set([...yes, ...no]).size, 7);
    assert.ok(yes.some((slug) => slug.includes("between-3pt0pct-and-3pt5pct")));
    assert.ok(GDP_GAME.onChainRules.includes("Exactly 3.0% resolves No"));
  });
});

/** Swap global fetch for one test, answering by URL substring. */
async function withFetch<T>(routes: Record<string, string>, run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    const key = Object.keys(routes).find((part) => url.includes(part));
    if (key === undefined) return new Response("not found", { status: 404 });
    return new Response(routes[key], { status: 200 });
  }) as typeof fetch;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

const NOWCAST_JSON = JSON.stringify([
  { chart: { subcaption: "2026-10" }, dataset: [{ seriesname: "Core PCE Inflation", data: [{ value: "0.31" }] }] },
  {
    chart: { subcaption: "2026-11" },
    dataset: [
      { seriesname: "Core CPI Inflation", data: [{ value: "0.20" }, { value: "0.211" }] },
      { seriesname: "Core PCE Inflation", data: [{ value: "0.25" }, { value: "0.268" }, { value: "" }] },
    ],
  },
]);

describe("fetchClevelandNowcast", () => {
  it("returns the latest non-empty value for the series and month", async () => {
    const value = await withFetch({ clevelandfed: NOWCAST_JSON }, () => fetchClevelandNowcast("2026-11", "Core PCE Inflation"));
    assert.equal(value, 0.268);
  });
  it("throws for a month or series it does not have", async () => {
    await withFetch({ clevelandfed: NOWCAST_JSON }, async () => {
      await assert.rejects(fetchClevelandNowcast("2026-12", "Core PCE Inflation"), /no chart/);
      await assert.rejects(fetchClevelandNowcast("2026-11", "PCE Inflation"), /no PCE Inflation value/);
    });
  });
});

describe("market evidence text", () => {
  it("core PCE: history from PCEPILFE, the nowcast, and the core CPI sibling", async () => {
    const csv = "observation_date,PCEPILFE\n2026-08-01,100\n2026-09-01,100.3\n2026-10-01,100.5\n";
    const evidence = await withFetch(
      { "id=PCEPILFE": csv, clevelandfed: NOWCAST_JSON, "KXCPICORE-26NOV-T0.2": JSON.stringify({ market: { yes_bid_dollars: "0.48", yes_ask_dollars: "0.50" } }) },
      () => CORE_PCE_GAME.loadEvidence(),
    );
    assert.match(evidence.history[0]!, /2026-09 0\.3%, 2026-10 0\.2%/);
    assert.match(evidence.forward[0]!, /0\.268%/);
    assert.match(evidence.forward[1]!, /0\.490/);
  });
  it("GDP: tells the agents about the exactly-3.0% venue difference, and survives missing sources", async () => {
    const evidence = await withFetch({ "id=A191RL1Q225SBEA": "observation_date,A\n2026-07-01,4.3\n", "id=GDPNOW": "observation_date,G\n2026-10-01,3.1\n" }, () => GDP_GAME.loadEvidence());
    assert.match(evidence.forward.join(" "), /exactly 3\.0% resolves NO here and on Kalshi/);
    assert.match(evidence.forward.join(" "), /Kalshi Q4 GDP above 2\.5%: unavailable/);
  });
});
