import { hbarToTinybars, parimutuelFillPrice, type MarketState } from "../hedera/trade.js";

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
// The fee was 0.05 HBAR until Dec 6, 2026 (HCS #1–#412). At season 2 balances (2–7 HBAR) most
// quarter-Kelly stakes were under 0.1 HBAR, so fees outweighed bets; 0.01 keeps the cost real but smaller.
// The floor was 1.25 HBAR through HCS #536. Once sizing counted gas (HCS #476), an agent between
// 1.25 and about 2.8 HBAR could never open a position that beats its first-buy gas, yet kept
// paying to forecast. At 3 HBAR, a 30-point edge at even odds still clears it (a test checks this).
export const GAME_STAKES = { thinkFeeHbar: 0.01, retireFloorHbar: 3 } as const;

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
  /** Smallest bet. Was 0.1 HBAR through HCS #434; at season 2 balances most Kelly stakes fell under it. */
  minBetHbar: 0.02,
  /** Minimum |forecast − pool price| before an agent bets. */
  minEdge: 0.03,
  /**
   * HBAR of gas for one `buy` call, by whether the agent already holds that side of that market.
   * The first buy writes a new storage slot in yesStake/noStake: 0.097–0.107 HBAR on testnet.
   * Later buys on the same side only update it: 0.068–0.076 HBAR (HashScan, Dec 5–6, 2026).
   * Both are rounded up. Gas is a hold filter on the Kelly stake, not part of the Kelly sizing,
   * so a stake is never raised to clear it. Through HCS #475 sizing ignored gas, and agents
   * paid 1.40 HBAR of gas to stake 1.38 HBAR; through HCS #536 it used one flat 0.08 HBAR.
   */
  gasFirstBetHbar: 0.11,
  gasRepeatBetHbar: 0.08,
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
  // The epsilon keeps float error (0.49999999…) from flooring a whole cent away.
  return Math.floor(stake * 100 + 1e-9) / 100;
}


/**
 * Expected profit in HBAR of staking `stakeHbar` on `side` at an average YES fill price of
 * `fillYes`, if the agent's probability is right: each HBAR on a side pays 1 / that side's price.
 */
export function expectedProfitHbar(probability: number, fillYes: number, side: "yes" | "no", stakeHbar: number): number {
  const p = side === "yes" ? probability : 1 - probability;
  const price = side === "yes" ? fillYes : 1 - fillYes;
  if (price <= 0 || price >= 1) return 0;
  return stakeHbar * (p / price - 1);
}

/** The part of an agent's game state that sizing reads and updates. */
export interface BudgetState {
  spentHbar: number;
  /** Most this agent may stake in this game, fixed from its balance on its first sizing. */
  gameBudgetHbar?: number;
  /** Sides of this market the agent already holds (from HCS, plus this game's fills): repeat buys cost less gas. */
  heldSides?: Set<"yes" | "no">;
}

/** Only a definite "can't pay" error on the forecast fee retires an agent; anything else (timeout, BUSY) sits it out. */
export function feeErrorRetires(reason: string): boolean {
  return /INSUFFICIENT_PAYER_BALANCE|INSUFFICIENT_ACCOUNT_BALANCE/.test(reason);
}

/** A bet is worth placing only if its expected profit is strictly more than its gas. */
export function beatsGas(expectedProfit: number, gasHbar: number): boolean {
  return expectedProfit > gasHbar;
}

/** Gas for the next buy on `side`, given what the agent already holds. */
export function gasForBetHbar(state: Pick<BudgetState, "heldSides">, side: "yes" | "no"): number {
  return state.heldSides?.has(side) ? GAME_LIMITS.gasRepeatBetHbar : GAME_LIMITS.gasFirstBetHbar;
}

/** Side and stake for one agent against the live pool, or a reason to hold. */
export function sizeBet(
  state: BudgetState,
  probability: number,
  market: MarketState,
  balanceHbar: number,
): { side: "yes" | "no"; stakeHbar: number; edge: number } | { hold: string; edge: number } {
  const edge = probability - market.yesPrice;
  if (Math.abs(edge) <= GAME_LIMITS.minEdge) return { hold: "edge below 3 points", edge };
  const side = edge > 0 ? "yes" : "no";
  const available = balanceHbar - GAME_LIMITS.reserveHbar;
  if (state.gameBudgetHbar === undefined) state.gameBudgetHbar = Math.max(0, available) * GAME_LIMITS.maxGameFraction;
  const room = state.gameBudgetHbar - state.spentHbar;
  if (available < GAME_LIMITS.minBetHbar || room < GAME_LIMITS.minBetHbar) {
    return { hold: `out of bankroll (${balanceHbar.toFixed(2)} HBAR left)`, edge };
  }
  let stake = kellyStakeHbar(probability, market.yesPrice, side, available, room);
  if (stake < GAME_LIMITS.minBetHbar) return { hold: `Kelly stake under ${GAME_LIMITS.minBetHbar} HBAR`, edge };
  // Re-size on the price this stake would actually get.
  const fillYes =
    side === "yes"
      ? parimutuelFillPrice(market.yesPool, market.noPool, "yes", hbarToTinybars(stake))
      : 1 - parimutuelFillPrice(market.yesPool, market.noPool, "no", hbarToTinybars(stake));
  if (fillYes <= 0 || fillYes >= 1 || (side === "yes" && fillYes >= probability) || (side === "no" && fillYes <= probability)) {
    return { hold: "price impact eats the edge", edge };
  }
  stake = Math.min(stake, kellyStakeHbar(probability, fillYes, side, available, room));
  if (stake < GAME_LIMITS.minBetHbar) return { hold: `Kelly stake under ${GAME_LIMITS.minBetHbar} HBAR after price impact`, edge };
  // A bet has to be expected to earn more than the gas it costs to place.
  const profit = expectedProfitHbar(probability, fillYes, side, stake);
  const gas = gasForBetHbar(state, side);
  if (!beatsGas(profit, gas)) {
    return { hold: `expected profit ${profit.toFixed(3)} HBAR under ${gas} HBAR gas`, edge };
  }
  return { side, stakeHbar: stake, edge };
}
