import { NOVEMBER_2026_CPI, NOVEMBER_2026_CPI_RULE } from "../contracts/november2026Cpi.js";
import type { Observation, Resolution } from "../types.js";

export function parseResolution(rawRule: string): Resolution {
  if (rawRule.trim() !== NOVEMBER_2026_CPI_RULE) {
    throw new Error(
      "This run only accepts the November 2026 CPI contract in src/contracts/november2026Cpi.ts",
    );
  }
  return NOVEMBER_2026_CPI;
}

export function matchesThreshold(value: number, rule: Resolution): boolean {
  switch (rule.comparison) {
    case "above":
      return value > rule.threshold;
    case "below":
      return value < rule.threshold;
    case "at_least":
      return value >= rule.threshold;
    case "at_most":
      return value <= rule.threshold;
  }
}

/** True when this print would have resolved the contract YES. */
export function eventFor(
  rule: Resolution,
): (current: Observation, previous: Observation | undefined) => boolean {
  return (current) => matchesThreshold(current.value, rule);
}
