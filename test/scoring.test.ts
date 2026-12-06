import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alreadyScored } from "../src/game/publishScores.js";
import { parimutuelPayout, scoreMarket } from "../src/game/scoring.js";
import type { TopicEntry } from "../src/hedera/mirror.js";
import type { HcsLogMessage } from "../src/types.js";

const market = "0.0.1#7";
let seq = 0;
function entry(message: Partial<HcsLogMessage>): TopicEntry {
  seq += 1;
  return { sequenceNumber: seq, consensusTimestamp: "0", raw: "", message: { kind: "pass", forecastId: "core_pce:x", committedAt: "", market, ...message } as HcsLogMessage };
}
const hbar = (n: number) => BigInt(Math.round(n * 1e8));

describe("parimutuelPayout", () => {
  it("pays winners the pot pro rata and losers nothing", () => {
    const pools = { yes: hbar(6), no: hbar(4) };
    assert.equal(parimutuelPayout(hbar(3), "yes", pools), hbar(5));
    assert.equal(parimutuelPayout(0n, "yes", pools), 0n);
    assert.equal(parimutuelPayout(hbar(1), "no", { yes: hbar(1), no: 0n }), 0n);
  });
});

describe("scoreMarket", () => {
  const A = "Ann@0.0.10";
  const B = "Bob@0.0.11";
  const topic = [
    // Ann: 0.8 then 0.6, buys YES 1 HBAR in round 1.
    entry({ kind: "bet", agent: A, game: "g", round: 1, probability: 0.8, marketPrice: 0.5, feeHbar: 0.01, side: "yes", stakeHbar: 1, season: 3 }),
    entry({ kind: "trade", agent: A, game: "g", round: 1, probability: 0.8, side: "yes", stakeHbar: 1, feeHbar: 0.01, season: 3 }),
    entry({ kind: "pass", agent: A, game: "g", round: 2, probability: 0.6, marketPrice: 0.5, feeHbar: 0.01, season: 3 }),
    // Bob: a NO bet in round 1 that failed to fill (bet + "trade failed" pass = one forecast), then 0.3.
    entry({ kind: "bet", agent: B, game: "g", round: 1, probability: 0.2, marketPrice: 0.5, feeHbar: 0.01, side: "no", stakeHbar: 1 }),
    entry({ kind: "pass", agent: B, game: "g", round: 1, probability: 0.2, marketPrice: 0.5, feeHbar: 0.01, note: "trade failed: BUSY" }),
    entry({ kind: "pass", agent: B, game: "g", round: 2, probability: 0.3, marketPrice: 0.5, feeHbar: 0.01 }),
    entry({ kind: "decision", game: "g", swarmProbability: 0.7 }),
    // Another market and an unrelated message are ignored.
    entry({ kind: "trade", agent: A, market: "0.0.1#1", game: "h", round: 1, side: "no", stakeHbar: 5 }),
  ];
  const pools = { yes: hbar(6), no: hbar(4) };

  it("scores each forecast once with Brier, against the outside price at the same moments", () => {
    const score = scoreMarket(topic, market, "yes", pools);
    const ann = score.agents.find((a) => a.agent === A)!;
    const bob = score.agents.find((a) => a.agent === B)!;
    assert.equal(ann.forecasts, 2);
    assert.equal(ann.meanBrier, Math.round(((0.2 ** 2 + 0.4 ** 2) / 2) * 1e4) / 1e4); // 0.1
    assert.equal(ann.benchmarkBrier, 0.25);
    assert.equal(bob.forecasts, 2); // the failed trade is not a second forecast
    assert.equal(bob.meanBrier, Math.round(((0.8 ** 2 + 0.7 ** 2) / 2) * 1e4) / 1e4);
    assert.equal(score.agents[0]!.agent, A); // ranked best first
    assert.equal(score.forecastId, "core_pce:x");
  });

  it("computes payout and P&L from fills only, with fees per round", () => {
    const score = scoreMarket(topic, market, "yes", pools);
    const ann = score.agents.find((a) => a.agent === A)!;
    const bob = score.agents.find((a) => a.agent === B)!;
    assert.equal(ann.yesHbar, 1);
    assert.equal(ann.payoutHbar, 1.6667); // 1 × 10 / 6
    assert.equal(ann.feesHbar, 0.02);
    assert.equal(ann.pnlHbar, Math.round((10 / 6 - 1 - 0.02) * 1e4) / 1e4);
    assert.equal(ann.season, 3);
    assert.equal(bob.noHbar, 0); // its bet never filled
    assert.equal(bob.pnlHbar, -0.02);
  });

  it("scores the swarm's decisions, and flips everything for NO", () => {
    const yes = scoreMarket(topic, market, "yes", pools);
    assert.deepEqual(yes.swarm, { decisions: 1, meanBrier: 0.09, lastProbability: 0.7 });
    const no = scoreMarket(topic, market, "no", pools);
    assert.equal(no.agents[0]!.agent, B);
    assert.equal(no.agents.find((a) => a.agent === A)!.payoutHbar, 0);
  });
});

describe("alreadyScored", () => {
  it("is true only once a release message for this market is on HCS", () => {
    assert.equal(alreadyScored([entry({ kind: "score" })], market), false);
    assert.equal(alreadyScored([entry({ kind: "release", market: "0.0.1#1" })], market), false);
    assert.equal(alreadyScored([entry({ kind: "release" })], market), true);
  });
});
