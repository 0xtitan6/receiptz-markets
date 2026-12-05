import { NotImplemented } from "../errors.js";
import type { TradeDecision, TradeVenue } from "../types.js";

/**
 * Where the order actually goes is still open:
 *   - Mimir (Hedera testnet prediction market, bring-your-own-agent API), or
 *   - a minimal parimutuel written in Solidity on Hedera EVM.
 *
 * Testnet USDC is ambiguous: 0.0.429274 (Circle) and 0.0.5449 (SaucerSwap).
 * Pick the token the venue settles, and do not mix them.
 */
export async function executeTrade(
  venue: TradeVenue,
  decision: TradeDecision,
): Promise<{ venueOrderId: string }> {
  void venue;
  void decision;
  throw new NotImplemented("hedera/trade");
}
