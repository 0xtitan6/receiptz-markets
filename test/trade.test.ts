import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ContractId } from "@hiero-ledger/sdk";
import { accountEvmAddress, hbarToTinybars, parimutuelFillPrice, poolPrice, redeemableTinybars, tinybarsToHbar } from "../src/hedera/trade.js";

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

describe("redeem pre-check (mirror node, mocked)", () => {
  const contract = ContractId.fromString("0.0.11747599");
  const address = "0x0000000000000000000000000000000000b35b11";
  async function withFetch<T>(handler: (url: string, body: string) => Response, run: () => Promise<T>): Promise<T> {
    const original = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push(String(init?.body ?? ""));
      return handler(url, String(init?.body ?? ""));
    }) as typeof fetch;
    try {
      return await run();
    } finally {
      globalThis.fetch = original;
    }
  }
  const word = (n: bigint) => `0x${n.toString(16).padStart(64, "0")}`;

  it("encodes payoutOf and redeemed calls and decodes their results", async () => {
    const seen: string[] = [];
    const result = await withFetch(
      (_url, body) => {
        const data = (JSON.parse(body) as { data: string }).data;
        seen.push(data);
        const value = data.startsWith("0x16df4910") ? 250_000_000n : 0n;
        return new Response(JSON.stringify({ result: word(value) }), { status: 200 });
      },
      () => redeemableTinybars(contract, 7, address),
    );
    assert.deepEqual(result, { payout: 250_000_000n, redeemed: false });
    const payoutCall = seen.find((d) => d.startsWith("0x16df4910"))!;
    assert.equal(payoutCall.length, 2 + 8 + 64 * 2);
    assert.ok(payoutCall.endsWith("b35b11"));
    assert.ok(payoutCall.slice(10, 74).endsWith("7"));
  });
  it("reads an account's EVM address and rejects a malformed one", async () => {
    const ok = await withFetch(() => new Response(JSON.stringify({ evm_address: address.toUpperCase().replace("0X", "0x") }), { status: 200 }), () => accountEvmAddress("0.0.11754257"));
    assert.equal(ok, address);
    await withFetch(() => new Response(JSON.stringify({ evm_address: "0x12" }), { status: 200 }), async () => {
      await assert.rejects(accountEvmAddress("0.0.1"), /No EVM address/);
    });
  });
});
