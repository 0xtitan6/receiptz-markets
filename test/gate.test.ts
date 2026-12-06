import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { README_GATE_EXAMPLE, decideTrade, gateThreshold } from "../src/gate/tradeGate.js";
import { canOpenTrade, gameMayBet, windowStatus } from "../src/gate/timing.js";
import { capLogOddsDelta, logOddsToProb, probToLogOdds } from "../src/logodds.js";
import { brierScore } from "../src/scoring/scorer.js";

describe("trade gate", () => {
  it("matches the README worked example (6.3 points)", () => {
    assert.ok(Math.abs(gateThreshold(README_GATE_EXAMPLE) - 0.063) < 1e-12);
  });
  it("passes when the edge equals the gate, trades just above it", () => {
    assert.equal(decideTrade(0.5 + 0.063, README_GATE_EXAMPLE).action, "pass");
    const trade = decideTrade(0.6, README_GATE_EXAMPLE);
    assert.equal(trade.action, "trade");
    assert.equal(trade.side, "yes");
    assert.equal(decideTrade(0.4, README_GATE_EXAMPLE).side, "no");
  });
  it("disagreement widens the gate", () => {
    const calm = gateThreshold({ ...README_GATE_EXAMPLE, disagreement: 0 });
    const split = gateThreshold({ ...README_GATE_EXAMPLE, disagreement: 0.3 });
    assert.ok(split > calm);
  });
  it("rejects invalid inputs", () => {
    assert.throws(() => gateThreshold({ ...README_GATE_EXAMPLE, price: 0 }));
    assert.throws(() => gateThreshold({ ...README_GATE_EXAMPLE, slippage: -1 }));
  });
});

describe("trade window", () => {
  const release = new Date("2026-12-10T13:30:00Z");
  const before = (minutes: number) => new Date(release.getTime() - minutes * 60_000);
  it("is too early more than 48 hours out", () => {
    assert.equal(windowStatus(before(48 * 60 + 1), release), "too_early");
  });
  it("opens at 48 hours and stays open until 2 hours", () => {
    assert.equal(windowStatus(before(48 * 60), release), "open");
    assert.equal(windowStatus(before(120), release), "open");
    assert.ok(canOpenTrade(before(600), release));
  });
  it("is too late inside 2 hours, hard stop inside 30 minutes, released after", () => {
    assert.equal(windowStatus(before(119), release), "too_late");
    assert.equal(windowStatus(before(30), release), "hard_stop");
    assert.equal(windowStatus(before(0), release), "released");
    assert.equal(windowStatus(before(-5), release), "released");
    assert.equal(canOpenTrade(before(60), release), false);
  });
});

describe("log-odds", () => {
  it("round-trips probabilities", () => {
    for (const p of [0.02, 0.3, 0.5, 0.71, 0.98]) assert.ok(Math.abs(logOddsToProb(probToLogOdds(p)) - p) < 1e-9);
  });
  it("caps jury adjustments and reports when the cap binds", () => {
    assert.deepEqual(capLogOddsDelta(0.5), { delta: 0.5, capped: false });
    assert.deepEqual(capLogOddsDelta(3), { delta: 1.25, capped: true });
    assert.deepEqual(capLogOddsDelta(-3), { delta: -1.25, capped: true });
    assert.throws(() => capLogOddsDelta(Number.NaN));
  });
});

describe("Brier score", () => {
  it("is 0 when right, 1 when certain and wrong", () => {
    assert.equal(brierScore(1, 1), 0);
    assert.equal(brierScore(1, 0), 1);
    assert.ok(Math.abs(brierScore(0.7, 1) - 0.09) < 1e-12);
    assert.throws(() => brierScore(1.2, 1));
  });
});

describe("gameMayBet", () => {
  const release = new Date("2026-12-23T13:30:00Z");
  const hoursBefore = (h: number) => new Date(release.getTime() - h * 3_600_000);
  it("allows bets weeks ahead and up to the 2-hour cutoff", () => {
    assert.equal(gameMayBet(hoursBefore(24 * 17), release), true);
    assert.equal(gameMayBet(hoursBefore(2.01), release), true);
  });
  it("stops inside 2 hours and after the release", () => {
    assert.equal(gameMayBet(hoursBefore(1.99), release), false);
    assert.equal(gameMayBet(hoursBefore(-1), release), false);
  });
});
