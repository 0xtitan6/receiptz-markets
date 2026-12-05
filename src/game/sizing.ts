/**
 * Per-agent guardrails. Bets are sized on the agent's real balance, so an agent
 * that loses bets less and an agent that wins bets more. With every agent on
 * fractional Kelly, the pool price is a wealth-weighted average of their beliefs
 * (Beygelzimer, Langford & Pennock 2012), and wealth moves toward the accurate ones.
 * No top-ups are needed: an agent that keeps losing fades out on its own.
 */
/**
 * Real stakes without top-ups:
 * - every forecast costs the agent thinkFeeHbar, paid to the operator before it may think
 *   (a stand-in for its inference bill, so the HBAR leaves the agents' economy);
 * - an agent whose balance falls below retireFloorHbar is retired: it stops forecasting
 *   and betting. Its balance only rises again if a market resolves in its favour.
 */
export const GAME_STAKES = { thinkFeeHbar: 0.05, retireFloorHbar: 1.25 } as const;

export const GAME_LIMITS = {
  /** HBAR an agent always keeps for fees; it never bets below this balance. */
  reserveHbar: 1,
  /** Fraction of full Kelly. */
  kellyFraction: 0.25,
  /** Most of its available balance an agent puts on one bet. */
  maxBetFraction: 0.1,
  /** Most of its available balance (at game start) an agent puts into one game. */
  maxGameFraction: 0.5,
  /** Absolute cap per bet, in HBAR. */
  maxBetHbar: 2,
  minBetHbar: 0.1,
  /** Minimum |forecast − pool price| before an agent bets. */
  minEdge: 0.03,
} as const;

/**
 * Stake in HBAR for one bet: fractional Kelly on the balance above the reserve,
 * capped per bet, per game and in absolute terms. `yesPrice` is the price the
 * stake is assumed to get.
 */
export function kellyStakeHbar(
  probability: number,
  yesPrice: number,
  side: "yes" | "no",
  availableHbar: number,
  gameRoomHbar: number,
): number {
  if (availableHbar <= 0 || gameRoomHbar <= 0 || yesPrice <= 0 || yesPrice >= 1) return 0;
  const p = side === "yes" ? probability : 1 - probability;
  const cost = side === "yes" ? yesPrice : 1 - yesPrice;
  const fullKelly = (p - cost) / (1 - cost);
  if (fullKelly <= 0) return 0;
  const fraction = Math.min(fullKelly * GAME_LIMITS.kellyFraction, GAME_LIMITS.maxBetFraction);
  const stake = Math.min(fraction * availableHbar, gameRoomHbar, GAME_LIMITS.maxBetHbar);
  return Math.floor(stake * 100) / 100;
}

