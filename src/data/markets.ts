import type { ConsensusPrice, MarketQuote, Resolution } from "../types.js";

const KALSHI = "https://external-api.kalshi.com/trade-api/v2";
const POLYMARKET = "https://gamma-api.polymarket.com";

interface KalshiMarket {
  market?: {
    yes_bid_dollars?: string;
    yes_ask_dollars?: string;
  };
  yes_bid_dollars?: string;
  yes_ask_dollars?: string;
}

interface PolymarketMarket {
  slug?: string;
  outcomePrices?: string | string[];
}

function midpoint(bid: number, ask: number): number {
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || ask < bid) {
    throw new Error("Quote book is not usable");
  }
  const mid = (bid + ask) / 2;
  if (mid <= 0 || mid >= 1) throw new Error("Midpoint is outside (0, 1)");
  return mid;
}

/** Kalshi YES midpoint for any ticker. Read only. */
export async function fetchKalshiMidpoint(ticker: string): Promise<number> {
  return (await fetchKalshi(ticker)).price;
}

async function fetchKalshi(ticker: string): Promise<MarketQuote> {
  const response = await fetch(`${KALSHI}/markets/${encodeURIComponent(ticker)}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`Kalshi ${response.status} for ${ticker}`);
  }
  const payload = (await response.json()) as KalshiMarket;
  const market = payload.market ?? payload;
  const bid = Number(market.yes_bid_dollars);
  const ask = Number(market.yes_ask_dollars);
  if (bid <= 0) {
    throw new Error(`Kalshi ${ticker} has no YES bid`);
  }
  return {
    venue: "kalshi",
    marketId: ticker,
    price: midpoint(bid, ask),
    asOf: new Date().toISOString(),
  };
}

function yesPrice(market: PolymarketMarket): number {
  const raw = market.outcomePrices;
  const parsed: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error(`Polymarket ${market.slug ?? "market"} has no outcome prices`);
  }
  const price = Number(parsed[0]);
  if (!Number.isFinite(price) || price < 0 || price > 1) {
    throw new Error(`Polymarket ${market.slug ?? "market"} YES price is ${String(parsed[0])}`);
  }
  return price;
}

/**
 * Sum the YES prices of the buckets that match the Kalshi threshold.
 * Polymarket lists exact prints. Those buckets are not averaged one-for-one with Kalshi.
 */
async function fetchPolymarket(rule: Resolution): Promise<MarketQuote> {
  const response = await fetch(
    `${POLYMARKET}/events?slug=${encodeURIComponent(rule.polymarketEventSlug)}`,
    { signal: AbortSignal.timeout(30_000) },
  );
  if (!response.ok) {
    throw new Error(`Polymarket ${response.status} for ${rule.polymarketEventSlug}`);
  }
  const payload = (await response.json()) as Array<{ markets?: PolymarketMarket[] }>;
  const markets = payload[0]?.markets ?? [];
  const bySlug = new Map(markets.map((market) => [market.slug, market]));
  let price = 0;
  for (const slug of rule.polymarketYesSlugs) {
    const market = bySlug.get(slug);
    if (!market) throw new Error(`Polymarket is missing bucket ${slug}`);
    price += yesPrice(market);
  }
  if (price <= 0 || price >= 1) {
    throw new Error(`Polymarket threshold price ${price.toFixed(4)} is outside (0, 1)`);
  }
  return {
    venue: "polymarket",
    marketId: rule.polymarketEventSlug,
    price,
    asOf: new Date().toISOString(),
  };
}

/**
 * Equal average of the Kalshi midpoint and the summed Polymarket buckets.
 * Volume weights are not applied.
 */
export async function fetchConsensusPrice(rule: Resolution): Promise<ConsensusPrice> {
  const [kalshi, polymarket] = await Promise.all([
    fetchKalshi(rule.kalshiTicker),
    fetchPolymarket(rule),
  ]);
  return {
    price: (kalshi.price + polymarket.price) / 2,
    quotes: [kalshi, polymarket],
  };
}

/** Closing line is read after the release, from the same venues. Not part of the pre-release pass. */
export async function fetchClosingPrice(rule: Resolution): Promise<number> {
  void rule;
  throw new Error("Closing price is captured after the release");
}
