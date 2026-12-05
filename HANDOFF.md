> **This is the original hackathon handoff brief, kept for history.** Most of what it lists has since been built, and some plans changed (for example, the trade venue is our own `ParimutuelMarket` on Hedera, and the agent game was added). For what ships today, see the [README](README.md): its Status table, the "Live on Hedera testnet" table and "Testing and audit".

# Handoff: Receiptz Markets, next steps

Context for Claude Code. Repo: https://github.com/naligant/receiptz-markets. The working code is on the `Prajeeth` branch; `main` has only the README. ETHGlobal Agentic Markets, start-from-scratch track, targeting Hedera's Smartest DeFi Agent prize.

## Update, Dec 5, 2026

Tasks 1–8 are done on `feature/0xtitan6`; task 9 is done except the merge into `main`. Deadline confirmed: **Dec 6, noon**. That is before the Dec 8 trade window, so the `--demo` trade (HCS #1 forecast → buy → HCS #2 trade on topic 0.0.11739786, market contract 0.0.11747599) is the submission trade. Still to do: push (needs collaborator access for 0xtitan6), merge into `main`, demo video, resolve the market after the Dec 10 release.

## Original state (reviewed Dec 5, 2026)

* About 1,700 lines of TypeScript. `npm run typecheck` passes; `npm start` prints the offline confirm sheet.
* Built: BLS CPI history and base rate (24-month half-life, Mar–Dec 2020 excluded); Kalshi and Polymarket price fetch; Cleveland Fed nowcast; log-odds prior blend; 4-model jury via NEAR AI Incognito with capped log-odds adjustments and median; TEE committer (`z-ai/glm-5.3-flash`, `stream: false`) with signature checks against the attested key; trade gate, timing window, quarter-Kelly sizing; HCS topic creation and message submit with receipt and consensus record.
* Not built: `src/hedera/trade.ts` (throws NotImplemented), HCS-14 identity, closing line value.
* The live network calls haven't been tested end to end yet. Run `npm run forecast` with real keys.

## Prize requirement that isn't met yet

The AI agent must decide on and execute at least one DeFi action on Hedera (trade, order, deposit, repayment or vote). Right now `pipeline.ts` turns every trade into a pass ("trade venue is not wired").

## Tasks, in priority order

1. Confirm the submission deadline (Hacker Dashboard; Dec 7 01:00 UTC vs Dec 10 23:59 UTC). The trade window for the Dec 10 CPI market opens Tue Dec 8, 8:30 am ET. If the deadline is earlier, add a clearly labeled `--demo` flag that bypasses the timing window for one trade, and say so in the README and HCS note.
2. Minimal parimutuel market contract in Solidity on Hedera EVM testnet (chain id 296, RPC `https://testnet.hashio.io/api`): create market, buy YES/NO into pools, implied price = yesPool / (yesPool + noPool), resolve (owner), redeem. Copy first-print resolution language from Kalshi's terms. Deploy, verify on HashScan.
3. Implement `executeTrade` against that contract, then wire it into `pipeline.ts` in place of the "not wired" pass.
4. Commit before trading, as separate messages: write a `forecast` HCS message and wait for its receipt, then execute the trade, then write a `trade` message with the transaction ID and the forecast message's sequence number. Passes still get logged.
5. Pick a strike near 50%. `KXCPI-26NOV-T-0.1` ("above −0.1%") resolves YES almost every month. Choose the Kalshi strike whose price is closest to 0.5 (likely 0.2 or 0.3) and update `src/contracts/november2026Cpi.ts`, including the Polymarket YES bucket list.
6. Jury resilience: `Promise.allSettled` in `collectVotes`, require at least 3 of 4 votes. Check the model IDs (`x-ai/grok-4.7`, `google/gemini-2.5-flash-lite`, etc.) against `GET https://cloud-api.near.ai/v1/models`.
7. Committer sanity check: fail the run if the committer's probability differs from the jury's by more than 0.01.
8. `npm run log`: read the topic from the mirror node (`https://testnet.mirrornode.hedera.com/api/v1/topics/{id}/messages?order=desc`), base64-decode, and print. For the demo video.
9. Merge `Prajeeth` into `main` and rewrite the README to match what actually ships. Mark everything else as planned. Attribute the research report's backtest numbers or rerun them in this repo.

## Things to keep in mind

* Start-from-scratch rules: no code, designs or assets from the older Receiptz repo.
* Don't commit `.env` or keys. Don't push, deploy to mainnet or spend real funds without asking.
* Two testnet tokens are both called "USDC" (`0.0.429274` Circle, `0.0.5449` SaucerSwap). The parimutuel can use HBAR to avoid this.
* Kalshi and Polymarket are price data only; no trades go there.
