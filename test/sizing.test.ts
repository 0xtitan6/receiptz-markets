import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GAME_LIMITS, GAME_STAKES, beatsGas, expectedProfitHbar, feeErrorRetires, gasForBetHbar, kellyStakeHbar, sizeBet, type BudgetState } from "../src/game/sizing.js";
import { hbarToTinybars, parimutuelFillPrice, type MarketState } from "../src/hedera/trade.js";
import { quarterKellySize } from "../src/gate/sizing.js";

function market(yesHbar: number, noHbar: number): MarketState {
  const yesPool = hbarToTinybars(yesHbar);
  const noPool = hbarToTinybars(noHbar);
  return {
    contractId: "0.0.1",
    marketId: 1,
    yesPool,
    noPool,
    yesPrice: yesHbar / (yesHbar + noHbar),
    outcome: "unresolved",
    closeTime: new Date(Date.now() + 86_400_000),
  } as MarketState;
}

describe("kellyStakeHbar", () => {
  it("returns 0 with no edge or the wrong side", () => {
    assert.equal(kellyStakeHbar(0.5, 0.5, "yes", 10, 10), 0);
    assert.equal(kellyStakeHbar(0.4, 0.5, "yes", 10, 10), 0);
    assert.equal(kellyStakeHbar(0.6, 0.5, "no", 10, 10), 0);
  });
  it("is quarter Kelly on the available balance", () => {
    // p 0.6 at 0.5: full Kelly 0.2, quarter 0.05, on 10 HBAR = 0.5.
    assert.equal(kellyStakeHbar(0.6, 0.5, "yes", 10, 10), 0.5);
    // Mirror image on the NO side.
    assert.equal(kellyStakeHbar(0.4, 0.5, "no", 10, 10), 0.5);
  });
  it("scales with balance, so losers bet less and winners more", () => {
    const poor = kellyStakeHbar(0.7, 0.5, "yes", 3, 100);
    const rich = kellyStakeHbar(0.7, 0.5, "yes", 19, 100);
    assert.ok(poor < rich);
  });
  it("caps at 10% of available, the game room, and 2 HBAR", () => {
    assert.equal(kellyStakeHbar(0.98, 0.02, "yes", 10, 10), 1); // 10% of 10
    assert.equal(kellyStakeHbar(0.98, 0.02, "yes", 10, 0.3), 0.3); // game room
    assert.equal(kellyStakeHbar(0.98, 0.02, "yes", 100, 100), GAME_LIMITS.maxBetHbar);
  });
  it("rejects invalid prices and empty balances", () => {
    assert.equal(kellyStakeHbar(0.7, 0, "yes", 10, 10), 0);
    assert.equal(kellyStakeHbar(0.7, 1, "yes", 10, 10), 0);
    assert.equal(kellyStakeHbar(0.7, 0.5, "yes", 0, 10), 0);
    assert.equal(kellyStakeHbar(0.7, 0.5, "yes", 10, 0), 0);
  });
  it("floors to whole hundredths of an HBAR", () => {
    const stake = kellyStakeHbar(0.61, 0.5, "yes", 7.77, 100);
    assert.equal(Math.round(stake * 100), stake * 100);
  });
});

describe("sizeBet", () => {
  it("holds when the edge is within 3 points", () => {
    const state: BudgetState = { spentHbar: 0 };
    const result = sizeBet(state, 0.52, market(5, 5), 10);
    assert.ok("hold" in result);
  });
  it("buys YES when the forecast is above the pool, NO when below", () => {
    const yes = sizeBet({ spentHbar: 0 }, 0.7, market(5, 5), 10);
    const no = sizeBet({ spentHbar: 0 }, 0.3, market(5, 5), 10);
    assert.ok("side" in yes && yes.side === "yes");
    assert.ok("side" in no && no.side === "no");
  });
  it("never stakes the 1 HBAR reserve", () => {
    const result = sizeBet({ spentHbar: 0 }, 0.9, market(5, 5), GAME_LIMITS.reserveHbar + 0.05);
    assert.ok("hold" in result);
  });
  it("fixes the game budget at half the available balance and respects it", () => {
    const state: BudgetState = { spentHbar: 0 };
    sizeBet(state, 0.7, market(5, 5), 11);
    assert.equal(state.gameBudgetHbar, (11 - GAME_LIMITS.reserveHbar) * GAME_LIMITS.maxGameFraction);
    state.spentHbar = state.gameBudgetHbar!;
    const result = sizeBet(state, 0.7, market(5, 5), 11);
    assert.ok("hold" in result && result.hold.includes("out of bankroll"));
  });
  it("re-sizes on the fill price so a thin pool gets a smaller stake", () => {
    const deep = sizeBet({ spentHbar: 0 }, 0.7, market(500, 500), 20);
    const thin = sizeBet({ spentHbar: 0 }, 0.7, market(10, 10), 20);
    assert.ok("stakeHbar" in deep && "stakeHbar" in thin);
    assert.ok(thin.stakeHbar < deep.stakeHbar);
  });
  it("holds when the expected profit would not cover the gas", () => {
    // The GDP game gmxb3vy2o: Ledger at 63% on a 48% pool with about 1 HBAR above its reserve.
    // Its Kelly stake is about 0.07 HBAR, for about 0.02 HBAR of expected profit against 0.08–0.11 HBAR of gas.
    const result = sizeBet({ spentHbar: 0 }, 0.63, market(5.3, 5.7), 2.01);
    assert.ok("hold" in result && result.hold.includes("gas"), JSON.stringify(result));
  });
  it("still bets when the expected profit beats the gas", () => {
    const result = sizeBet({ spentHbar: 0 }, 0.7, market(5, 5), 10);
    assert.ok("stakeHbar" in result);
    const fill = parimutuelFillPrice(hbarToTinybars(5), hbarToTinybars(5), "yes", hbarToTinybars(result.stakeHbar));
    assert.ok(expectedProfitHbar(0.7, fill, "yes", result.stakeHbar) > GAME_LIMITS.gasFirstBetHbar);
  });
  it("charges first-buy gas on a new side and repeat gas on a side already held", () => {
    assert.equal(gasForBetHbar({}, "yes"), GAME_LIMITS.gasFirstBetHbar);
    assert.equal(gasForBetHbar({ heldSides: new Set(["no"]) }, "yes"), GAME_LIMITS.gasFirstBetHbar);
    assert.equal(gasForBetHbar({ heldSides: new Set(["yes"]) }, "yes"), GAME_LIMITS.gasRepeatBetHbar);
    assert.ok(GAME_LIMITS.gasRepeatBetHbar < GAME_LIMITS.gasFirstBetHbar);
  });
  it("takes a bet as a repeat buy that it holds as a first buy", () => {
    // Expected profit lands between the two gas costs: 0.1 HBAR stake at even odds, p 0.95 -> 0.09 HBAR.
    const deep = market(500, 500);
    const balance = 2;
    const first = sizeBet({ spentHbar: 0 }, 0.95, deep, balance);
    const repeat = sizeBet({ spentHbar: 0, heldSides: new Set(["yes"]) }, 0.95, deep, balance);
    assert.ok("hold" in first && first.hold.includes("0.11 HBAR gas"), JSON.stringify(first));
    assert.ok("stakeHbar" in repeat, JSON.stringify(repeat));
  });
  it("needs expected profit strictly above gas", () => {
    assert.equal(beatsGas(0.08, 0.08), false);
    assert.equal(beatsGas(0.0800001, 0.08), true);
    assert.equal(beatsGas(-0.1, 0.08), false);
  });
  it("applies the gas check on the NO side too", () => {
    const result = sizeBet({ spentHbar: 0 }, 0.37, market(5.3, 5.7), 2.01);
    assert.ok("hold" in result && result.hold.includes("gas"), JSON.stringify(result));
  });
  it("holds when its own price impact would eat the edge", () => {
    const result = sizeBet({ spentHbar: 0 }, 0.56, market(0.05, 0.05), 20);
    assert.ok("hold" in result);
  });
});

describe("expectedProfitHbar", () => {
  it("is stake × (p / price − 1) on either side", () => {
    assert.ok(Math.abs(expectedProfitHbar(0.6, 0.5, "yes", 1) - 0.2) < 1e-12);
    assert.ok(Math.abs(expectedProfitHbar(0.4, 0.5, "no", 1) - 0.2) < 1e-12);
  });
  it("is negative with no edge and 0 on an invalid price", () => {
    assert.ok(expectedProfitHbar(0.4, 0.5, "yes", 1) < 0);
    assert.equal(expectedProfitHbar(0.6, 1, "yes", 1), 0);
  });
});

describe("retirement floor", () => {
  it("sits above the reserve plus one forecast fee plus a minimum bet", () => {
    assert.ok(GAME_STAKES.retireFloorHbar >= GAME_LIMITS.reserveHbar + GAME_STAKES.thinkFeeHbar + GAME_LIMITS.minBetHbar);
  });
  it("leaves an agent at the floor able to beat gas with a 30-point edge at even odds", () => {
    const result = sizeBet({ spentHbar: 0 }, 0.8, market(500, 500), GAME_STAKES.retireFloorHbar);
    assert.ok("stakeHbar" in result, JSON.stringify(result));
  });
  it("is not lower than needed: half a HBAR under it, the same bet cannot beat gas", () => {
    const result = sizeBet({ spentHbar: 0 }, 0.8, market(500, 500), GAME_STAKES.retireFloorHbar - 0.5);
    assert.ok("hold" in result && result.hold.includes("gas"), JSON.stringify(result));
  });
});

describe("quarterKellySize (forecast pipeline)", () => {
  it("is capped at 2% of bankroll", () => {
    assert.equal(quarterKellySize(0.95, 0.5, "yes"), 0.02);
  });
  it("sizes to zero on negative edge", () => {
    assert.equal(quarterKellySize(0.4, 0.5, "yes"), 0);
  });
  it("throws on prices outside (0, 1)", () => {
    assert.throws(() => quarterKellySize(0.5, 1, "yes"));
    assert.throws(() => quarterKellySize(1, 0.5, "yes"));
  });
});

describe("feeErrorRetires", () => {
  it("retires only on a definite insufficient-balance error", () => {
    assert.equal(feeErrorRetires("receipt for transaction failed with status INSUFFICIENT_PAYER_BALANCE"), true);
    assert.equal(feeErrorRetires("INSUFFICIENT_ACCOUNT_BALANCE"), true);
    assert.equal(feeErrorRetires("BUSY"), false);
    assert.equal(feeErrorRetires("The operation was aborted due to timeout"), false);
  });
});
