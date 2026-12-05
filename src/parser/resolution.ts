import { NotImplemented } from "../errors.js";
import type { Resolution } from "../types.js";

/**
 * Turn a market's resolution rule into series, threshold, release time,
 * and an explicit first-print flag. The agent does not forecast a vague
 * headline; it forecasts this struct.
 */
export function parseResolution(rawRule: string): Resolution {
  void rawRule;
  throw new NotImplemented("parser/resolution");
}
