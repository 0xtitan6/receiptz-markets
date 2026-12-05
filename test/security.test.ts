import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { errorText, redactSecrets } from "../src/config.js";
import { demoTradeUsed } from "../src/hedera/mirror.js";
import { payload } from "../src/hedera/hcs.js";
import { expectedSignedTexts, recoverSigner } from "../src/near/client.js";
import type { HcsLogMessage } from "../src/types.js";

// The demo forecast on HCS topic 0.0.11739786, message #1 (Dec 5, 2026).
const HCS1 = {
  text: "z-ai/glm-5.3-flash:b6128fe6eb41f84a32de5b911f11866e4812a4bbc247a1ec27aea7727df22d1d:04ee50b7daac71a6d2164b5d68c598ac91fea246c99da39312aa533fd06eb0c2",
  signature:
    "0xb23975b4c52fc6ae72df4119c4e5bea6953ec49f89ecb48439a0a60526f6d60e57402a4772943da900185e186b679fd418ba0ba1aaafbdd65ad551821d92277c1c",
  /** Signing address in NEAR AI's attestation report for z-ai/glm-5.3-flash. */
  teeKey: "0x3b753B4406613C5E70ae640508632b600424fA0c",
};

describe("recoverSigner (ECDSA verification of model signatures)", () => {
  it("recovers the attested TEE key from the forecast stored on HCS", () => {
    assert.equal(recoverSigner(HCS1.text, HCS1.signature), HCS1.teeKey);
  });
  it("recovers a different signer if one hash is changed", () => {
    const tampered = HCS1.text.replace("b6128fe6", "b6128fe7");
    assert.notEqual(recoverSigner(tampered, HCS1.signature), HCS1.teeKey);
  });
  it("returns undefined for a malformed signature", () => {
    assert.equal(recoverSigner(HCS1.text, "0x1234"), undefined);
  });
});

describe("secret redaction", () => {
  it("removes every key-like env value from error text", () => {
    process.env.TEST_AGENT_KEY = "302e020100300506032b657004220420deadbeefcafe";
    process.env.TEST_API_KEY = "sk-test-0123456789";
    const text = redactSecrets(`failed with 302e020100300506032b657004220420deadbeefcafe and sk-test-0123456789`);
    assert.equal(text, "failed with [redacted] and [redacted]");
    assert.equal(errorText(new Error("key sk-test-0123456789 rejected")), "key [redacted] rejected");
    delete process.env.TEST_AGENT_KEY;
    delete process.env.TEST_API_KEY;
  });
});

describe("demoTradeUsed", () => {
  const page = (messages: object[], next: string | null) =>
    new Response(
      JSON.stringify({
        messages: messages.map((m, i) => ({ sequence_number: i + 1, consensus_timestamp: "0", message: Buffer.from(JSON.stringify(m)).toString("base64") })),
        links: { next },
      }),
    );
  it("finds the demo trade on an early page and stops reading", async () => {
    let calls = 0;
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      calls += 1;
      return calls === 1 ? page([{ kind: "forecast" }, { kind: "trade", demo: true }], "/next") : page([], null);
    }) as typeof fetch;
    try {
      assert.equal(await demoTradeUsed("0.0.1"), true);
      assert.equal(calls, 1);
    } finally {
      globalThis.fetch = original;
    }
  });
  it("returns false when the whole topic has no demo trade", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => page([{ kind: "trade" }, { kind: "pass", demo: true }], null)) as typeof fetch;
    try {
      assert.equal(await demoTradeUsed("0.0.1"), false);
    } finally {
      globalThis.fetch = original;
    }
  });
  it("refuses rather than guesses when the topic is too long to scan", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => page([{ kind: "pass" }], "/next")) as typeof fetch;
    try {
      await assert.rejects(demoTradeUsed("0.0.1", 3));
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("signed-text contract", () => {
  const [model, req, res] = ["z-ai/glm-5.3-flash", "aa", "bb"];
  it("TEE calls accept only model:request:response, the form verify-signatures checks", () => {
    assert.deepEqual(expectedSignedTexts(model, req, res, true), ["z-ai/glm-5.3-flash:aa:bb"]);
  });
  it("gateway calls also accept request:response, and nothing looser", () => {
    const allowed = expectedSignedTexts(model, req, res, false);
    assert.ok(allowed.includes("aa:bb"));
    assert.ok(!allowed.includes("bb:aa"));
    assert.ok(!allowed.includes("prefix aa:bb"));
  });
  it("the real HCS #1 forecast's text matches the TEE form exactly", () => {
    const [m, r, s2] = HCS1.text.split(":");
    assert.deepEqual(expectedSignedTexts(m!, r!, s2!, true), [HCS1.text]);
  });
});

describe("HCS payload", () => {
  const base: HcsLogMessage = { kind: "forecast", forecastId: "f", committedAt: "t", signature: "0x" + "ab".repeat(65) };
  it("drops the note, never the signature, to fit 1,024 bytes", () => {
    const out = JSON.parse(payload({ ...base, note: "n".repeat(900) }));
    assert.equal(out.note, undefined);
    assert.equal(out.signature, base.signature);
  });
  it("refuses a signed message that still doesn't fit", () => {
    assert.throws(() => payload({ ...base, reasoningHash: "h".repeat(1000) }), /refusing to drop the signature/);
  });
  it("scrubs secrets from anything written to HCS", () => {
    process.env.TEST_HEX_KEY = "0x" + "c0ffee".repeat(8);
    const out = payload({ kind: "pass", forecastId: "f", committedAt: "t", note: `failed: ${"c0ffee".repeat(8)}` });
    assert.ok(!out.includes("c0ffee"), "the key without its 0x prefix must be redacted too");
    delete process.env.TEST_HEX_KEY;
  });
});
