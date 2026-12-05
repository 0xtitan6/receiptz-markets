import type { Resolution } from "../types.js";

const POLYMARKET = "https://gamma-api.polymarket.com";

/**
 * Polymarket buckets that make up the NO side of "CPI above -0.2%":
 * a print of -0.2 or lower.
 */
export const NOVEMBER_2026_CPI_NO_SLUGS = [
  "will-november-2026-cpi-mom-be-neg0pt2",
  "will-november-2026-cpi-mom-be-neg0pt3-or-lower",
];

export interface Bucket {
  slug: string;
  /** YES price of this exact-print bucket. */
  price: number;
  /** CLOB token id for the bucket's YES outcome, for placing an order later. */
  yesTokenId?: string;
}

interface GammaMarket {
  slug?: string;
  outcomePrices?: string | string[];
  clobTokenIds?: string | string[];
}

function parseList(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  const parsed: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
  return Array.isArray(parsed) ? parsed.map(String) : [];
}

/** Live YES price and token id of every bucket in the event. Read only; no keys. */
export async function fetchBuckets(rule: Resolution): Promise<Map<string, Bucket>> {
  const response = await fetch(`${POLYMARKET}/events?slug=${encodeURIComponent(rule.polymarketEventSlug)}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Polymarket ${response.status} for ${rule.polymarketEventSlug}`);
  const payload = (await response.json()) as Array<{ markets?: GammaMarket[] }>;
  const buckets = new Map<string, Bucket>();
  for (const market of payload[0]?.markets ?? []) {
    if (!market.slug) continue;
    const price = Number(parseList(market.outcomePrices)[0]);
    if (!Number.isFinite(price)) continue;
    buckets.set(market.slug, { slug: market.slug, price, yesTokenId: parseList(market.clobTokenIds)[0] });
  }
  return buckets;
}

export interface OrderLeg {
  slug: string;
  price: number;
  usdc: number;
  yesTokenId?: string;
}

export interface PolymarketProposal {
  side: "yes" | "no";
  /** Price of the whole side: the sum of its buckets. */
  sidePrice: number;
  totalUsdc: number;
  legs: OrderLeg[];
}

/**
 * Polymarket lists exact prints, so one side of "above -0.2%" is several buckets.
 * Buying YES on each bucket in proportion to its price replicates the side.
 * Buckets under 1 cent are skipped: their weight is negligible.
 */
export function proposeOrder(
  side: "yes" | "no",
  buckets: Map<string, Bucket>,
  yesSlugs: string[],
  noSlugs: string[],
  totalUsdc: number,
): PolymarketProposal {
  const slugs = side === "yes" ? yesSlugs : noSlugs;
  const legs = slugs
    .map((slug) => buckets.get(slug))
    .filter((bucket): bucket is Bucket => bucket !== undefined && bucket.price >= 0.01);
  const sidePrice = legs.reduce((sum, leg) => sum + leg.price, 0);
  if (legs.length === 0 || sidePrice <= 0) throw new Error(`No Polymarket buckets to buy for ${side}`);
  return {
    side,
    sidePrice,
    totalUsdc,
    legs: legs.map((leg) => ({
      slug: leg.slug,
      price: leg.price,
      usdc: Math.round((totalUsdc * leg.price * 100) / sidePrice) / 100,
      yesTokenId: leg.yesTokenId,
    })),
  };
}
