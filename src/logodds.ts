const EPSILON = 1e-6;

export function clampProbability(p: number): number {
  if (!Number.isFinite(p)) {
    throw new Error("probability must be finite");
  }
  return Math.min(1 - EPSILON, Math.max(EPSILON, p));
}

export function probToLogOdds(p: number): number {
  const clamped = clampProbability(p);
  return Math.log(clamped / (1 - clamped));
}

export function logOddsToProb(logOdds: number): number {
  if (!Number.isFinite(logOdds)) {
    throw new Error("log-odds must be finite");
  }
  return 1 / (1 + Math.exp(-logOdds));
}

/** Jury adjustments are capped near ±1.0 to ±1.5 log-odds. Default sits in the middle. */
export const DEFAULT_LOG_ODDS_CAP = 1.25;

export function capLogOddsDelta(
  delta: number,
  cap: number = DEFAULT_LOG_ODDS_CAP,
): { delta: number; capped: boolean } {
  if (!Number.isFinite(delta)) {
    throw new Error("log-odds delta must be finite");
  }
  if (cap <= 0) {
    throw new Error("log-odds cap must be positive");
  }
  const applied = Math.max(-cap, Math.min(cap, delta));
  return { delta: applied, capped: applied !== delta };
}
