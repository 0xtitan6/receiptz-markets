import { NotImplemented } from "../errors.js";
import type { ConsensusPrice, Resolution } from "../types.js";

/**
 * Read Kalshi and Polymarket prices for the contract.
 * These quotes are the consensus benchmark and, later, the closing line.
 * This module must not place orders.
 */
export async function fetchConsensusPrice(rule: Resolution): Promise<ConsensusPrice> {
  void rule;
  throw new NotImplemented("data/markets");
}

/** Price at the close of the pre-release window. Input to closing line value. */
export async function fetchClosingPrice(rule: Resolution): Promise<number> {
  void rule;
  throw new NotImplemented("data/markets closing price");
}
