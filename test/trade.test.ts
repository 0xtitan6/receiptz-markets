import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hbarToTinybars, parimutuelFillPrice, poolPrice, tinybarsToHbar } from "../src/hedera/trade.js";

describe("HBAR and tinybar conversion", () => {
  it("1 HBAR is 100,000,000 tinybars", () => {
    assert.equal(hbarToTinybars(1), 100_000_000n);
    assert.equal(tinybarsToHbar(100_000_000n), 1);
  });
  it("rounds fractional HBAR to whole tinybars without float drift", () => {
    assert.equal(hbarToTinybars(0.1), 10_000_000n);
    assert.equal(hbarToTinybars(0.29), 29_000_000n);
    assert.equal(hbarToTinybars(1.53), 153_000_000n);
  });
  it("round-trips typical stakes", () => {
    for (const hbar of [0.01, 0.11, 0.17, 0.89, 2, 15]) assert.equal(tinybarsToHbar(hbarToTinybars(hbar)), hbar);
  });
});

describe("poolPrice", () => {
  it("is 0.5 for an empty market, like the contract", () => {
    assert.equal(poolPrice(0n, 0n), 0.5);
  });
  it("is the YES share of the pot", () => {
    assert.equal(poolPrice(3n, 1n), 0.75);
    assert.equal(poolPrice(0n, 5n), 0);
    assert.equal(poolPrice(5n, 0n), 1);
  });
});

describe("parimutuelFillPrice", () => {
  const five = hbarToTinybars(5);
  it("YES buy is priced at the YES share after the stake is added", () => {
    // 5/5 pool, buy YES 5: YES share becomes 10/15.
    assert.ok(Math.abs(parimutuelFillPrice(five, five, "yes", five) - 2 / 3) < 1e-6);
  });
  it("NO buy returns the NO side's price, not the YES price", () => {
    assert.ok(Math.abs(parimutuelFillPrice(five, five, "no", five) - 2 / 3) < 1e-6);
  });
  it("a bigger stake gets a worse price (price impact)", () => {
    const small = parimutuelFillPrice(five, five, "yes", hbarToTinybars(0.1));
    const big = parimutuelFillPrice(five, five, "yes", hbarToTinybars(2));
    assert.ok(small < big);
    assert.ok(small > 0.5);
  });
});
