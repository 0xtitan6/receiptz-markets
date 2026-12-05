import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { errorText, redactSecrets } from "../src/config.js";
import { demoTradeUsed } from "../src/hedera/mirror.js";
import { recoverSigner } from "../src/near/client.js";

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
