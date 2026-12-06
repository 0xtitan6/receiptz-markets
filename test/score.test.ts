import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NOVEMBER_2026_CPI } from "../src/contracts/november2026Cpi.js";
import { JANUARY_2027_FED } from "../src/contracts/january2027Fed.js";
import type { TopicEntry } from "../src/hedera/mirror.js";
import { forecastsToScore, priorRelease } from "../src/scoring/select.js";
import { resolvedYes } from "../src/scoring/scorer.js";
import type { HcsLogMessage } from "../src/types.js";

const MARKET = "0.0.1#1";

function entry(sequenceNumber: number, message: HcsLogMessage): TopicEntry {
  return { sequenceNumber, consensusTimestamp: "0", message, raw: "" };
}

function forecast(partial: Partial<HcsLogMessage>): HcsLogMessage {
  return {
    kind: "forecast",
    forecastId: "cpi",
    committedAt: "2026-12-01T00:00:00.000Z",
    market: MARKET,
    probability: 0.7,
    ...partial,
  };
}

describe("resolvedYes", () => {
  it("treats a CPI print above the strike as YES and the strike itself as NO", () => {
    assert.equal(resolvedYes(NOVEMBER_2026_CPI, -0.1), true);
    assert.equal(resolvedYes(NOVEMBER_2026_CPI, -0.2), false);
  });

  it("treats only an exact 25 bp Fed hike as YES", () => {
    assert.equal(resolvedYes(JANUARY_2027_FED, 25), true);
    assert.equal(resolvedYes(JANUARY_2027_FED, 50), false);
    assert.equal(resolvedYes(JANUARY_2027_FED, 0), false);
  });
});

describe("forecastsToScore", () => {
  it("scores forecasts, bets, holds, and the swarm decision once", () => {
    const entries = [
      entry(1, forecast({ kind: "forecast" })),
      entry(2, forecast({ kind: "bet", agent: "Ledger@0.0.2" })),
      entry(3, forecast({ kind: "pass", agent: "Tape@0.0.3", probability: 0.4 })),
      entry(4, forecast({ kind: "pass", forecastSeq: 2, note: "trade failed" })),
      entry(5, forecast({ kind: "trade", forecastSeq: 2 })),
      entry(6, forecast({ kind: "decision", probability: 0.55 })),
      entry(7, forecast({ kind: "forecast", market: "0.0.1#2" })),
    ];
    const pending = forecastsToScore(entries, MARKET);
    assert.deepEqual(pending.map((item) => item.sequenceNumber), [1, 2, 3, 6]);
  });

  it("skips a forecast that already has a score message", () => {
    const entries = [
      entry(1, forecast({ kind: "bet" })),
      entry(8, forecast({ kind: "score", forecastSeq: 1, brier: 0.09, probability: 0.7 })),
    ];
    assert.equal(forecastsToScore(entries, MARKET).length, 0);
    assert.equal(priorRelease(entries, MARKET), undefined);
  });

  it("finds an existing first-print message for the market", () => {
    const release = entry(9, forecast({ kind: "release", releaseHash: "abc", probability: undefined }));
    assert.equal(priorRelease([release], MARKET)?.sequenceNumber, 9);
  });
});
