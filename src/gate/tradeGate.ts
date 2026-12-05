import type { GateInputs, TradeDecision } from "../types.js";

/**
 * Minimum |edge| required to trade, in probability units.
 *
 *   price × fee + expected slippage + safety margin + k × jury disagreement
 *
 * README example: price 0.50, fee 2%, slippage 0.8pt, margin 0.5pt,
 * jury spread 4pt, k = 1 → 0.063 (6.3 points).
 */
export function gateThreshold(input: GateInputs): number {
  const { price, feeRate, slippage, safetyMargin, disagreement, k } = input;
  if (price <= 0 || price >= 1) {
    throw new Error("price must be in (0, 1)");
  }
  if (feeRate < 0 || slippage < 0 || safetyMargin < 0 || disagreement < 0 || k < 0) {
    throw new Error("gate inputs must be non-negative");
  }
  return price * feeRate + slippage + safetyMargin + k * disagreement;
}

export function decideTrade(
  forecast: number,
  input: GateInputs,
): TradeDecision {
  const gate = gateThreshold(input);
  const edge = forecast - input.price;
  const absEdge = Math.abs(edge);
  if (absEdge <= gate) {
    return {
      action: "pass",
      edge,
      gate,
      reason: "no trade, edge below gate",
    };
  }
  return {
    action: "trade",
    edge,
    gate,
    side: edge > 0 ? "yes" : "no",
    reason: "edge clears fees, slippage, margin, and jury disagreement",
  };
}

/** The worked example from the README, in probability units. */
export const README_GATE_EXAMPLE: GateInputs = {
  price: 0.5,
  feeRate: 0.02,
  slippage: 0.008,
  safetyMargin: 0.005,
  disagreement: 0.04,
  k: 1,
};
