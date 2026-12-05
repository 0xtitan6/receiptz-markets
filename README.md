# Receiptz Markets

**A forecasting agent for prediction markets on scheduled US economic data releases, with every forecast committed to Hedera before the data comes out.**

Built for ETHGlobal Agentic Markets (start-from-scratch track), targeting Hedera's *Smartest DeFi Agent* prize.

> **The pitch:** a public, tamper-evident track record of forecasts committed *before* government data releases. This is not "our AI beats the market." See [What we claim (and don't)](#what-we-claim-and-dont).

---

## What it does

Receiptz forecasts prediction markets that resolve on scheduled US economic releases: the jobs report, the unemployment rate, CPI and weekly jobless claims. Before each release the agent:

1. **Parses the resolution rule** into a precise question: series, threshold, release date, first print vs revised.
2. **Computes a statistical prior** that blends the market price with the historical base rate from BLS/DOL data.
3. **Convenes a jury** of models from different labs, each of which adjusts that prior by a capped amount.
4. **Commits the forecast** to Hedera Consensus Service (HCS), timestamped before the release.
5. **Trades on Hedera** only if the edge clears a gate that accounts for fees, slippage and jury disagreement.
6. **Scores itself** after the release (Brier score, closing line value) and logs the result to HCS too.

Every decision is logged on HCS, **including the decision not to trade.**

---

## Architecture

```
 Market (Kalshi / Polymarket price)      BLS / DOL history      Leading indicators
              │                                 │                        │
              └──────────────┬──────────────────┴────────────────────────┘
                             ▼
                  ┌──────────────────────┐
                  │  Resolution parser   │  series · threshold · date · first print
                  └──────────┬───────────┘
                             ▼
                  ┌──────────────────────┐
                  │  Statistical prior   │  market price ⊕ base rate
                  └──────────┬───────────┘
                             ▼
                  ┌──────────────────────┐
                  │  Model jury          │  Claude · GPT · Gemini · Grok (NEAR AI Incognito)
                  │  capped log-odds Δ   │  median combine, no extremizing
                  └──────────┬───────────┘
                             ▼
                  ┌──────────────────────┐
                  │  Committed forecast  │  glm-5.3-flash in a TEE (model-level signature)
                  └──────────┬───────────┘
                             ▼
             ┌───────────────┴────────────────┐
             ▼                                ▼
   ┌──────────────────┐             ┌──────────────────┐
   │  HCS commit log  │◀────────────│  Trade gate      │──▶ Hedera trade (or logged refusal)
   └──────────────────┘             └──────────────────┘
             ▲
             └──── Post-release scoring (Brier, CLV)
```

### Components

| Component | Role |
|---|---|
| **Data layer** | Market prices (Kalshi, Polymarket) for the consensus benchmark and closing line; BLS API for base rates; weekly jobless claims and the Cleveland Fed inflation nowcast as leading indicators |
| **Prior** | Blend of market price and historical base rate |
| **Jury** | Multi-lab models through NEAR AI Cloud, each returning a capped adjustment to the prior |
| **Committer** | Attested TEE model that writes the final forecast; its signed hashes go to HCS |
| **Trade gate and sizing** | Decides whether to trade and how much |
| **Hedera layer** | HCS audit log, on-chain trade execution, HCS-14 agent identity |
| **Scorer** | Captures the first-print number at release, then scores the forecast |

---

## How the agent decides

### 1. Prior

The prior blends the market price with the historical base rate. Research (the AIA Forecaster paper) found that a market price adjusted by a model beats either one alone.

**Base rates** come from the BLS API. They weight recent history toward the last ~2 years and exclude March–December 2020. For context: over the last 10 years, 77% of months saw the unemployment rate move by −0.1, 0.0 or +0.1 points, and a rise of +0.3 or more never happened.

**Leading indicators:** weekly jobless claims (all labor releases) and the Cleveland Fed inflation nowcast (CPI only). Indeed postings data is deliberately excluded because its correlation flips sign.

### 2. Jury

- Each juror returns an adjustment to the prior **in log-odds, capped at about ±1.0–1.5**. Every time the cap binds, it's logged.
- Adjustments are combined with the **median**.
- **No extremizing.** The models share training data, so their agreement is less independent than it looks.
- **Prompting:** the base rate is given to the models as a fact. They are *not* told to "reason like a Bayesian", since research found that hurts.

### 3. Trade gate

The agent trades only if:

```
edge > price × fee + expected slippage + safety margin + k × jury disagreement
```

*Example:* price 0.50, 2% fee, 0.8-point slippage, 0.5-point margin and a 4-point jury spread give a **6.3-point gate**.

### 4. Sizing

- **Quarter Kelly**, sized on the actual fill price (not the quoted price)
- **2% hard cap** per trade

### 5. Timing

- Trade window: **48 hours to 2 hours** before the release, with a **hard stop 30 minutes** before.
- No post-release trading: Kalshi closes 1 minute before the data, and Polymarket reprices about 30 seconds after.

### 6. Refusals

A "no trade, edge below gate" decision is logged to HCS just like a trade. **Expect the agent to pass often.** That's the guardrails working.

### Backtesting

Only the **statistical prior** is backtested. LLM forecasts can't be fairly backtested on past events because the models already know the outcomes.

---

## Verifiable inference (NEAR AI Cloud)

- **Endpoint:** `https://cloud-api.near.ai/v1` (the old `api.near.ai` is retired).
- **Jury:** models from different labs (Claude, GPT, Gemini, Grok) run through NEAR AI's Incognito tier, which provides gateway-level signatures.
- **Committed forecast:** written by `z-ai/glm-5.3-flash` running in a TEE, which provides a model-level signature. This call uses `stream: false`, because in testing only non-streamed GLM calls received model-level signatures.
- **Why not a TEE-only jury?** The available attested models share one operator and fleet, so they wouldn't be independent jurors.
- **What's signed:** `model_id : sha256(request) : sha256(response)`. Those hashes go into the HCS message, not the full text.
- **Cost:** `glm-5.3-flash` is $0.08 in / $0.50 out per million tokens, so a forecast costs well under a cent.

---

## Hedera integration

- **SDK:** `@hashgraph/hedera-agent-kit` v4 plus `@hiero-ledger/sdk`. The old `hedera-agent-kit` npm package is deprecated.
- **HCS logging:** about $0.00025 per message, 1,024 bytes per chunk, so jury reasoning is hashed, not inlined. We write HCS logs ourselves and check the receipt before acting. (The Agent Kit's audit-trail hook only logs to the console if a write fails.) Logs are read back through the mirror node; messages come back base64-encoded.
- **Agent identity:** HCS-14.
- **Trade venue:** *TBD.* Either [Mimir](https://github.com/enliven17/mimir-ethglobal) (a live prediction market on Hedera testnet with a bring-your-own-agent API) or our own minimal parimutuel market in Solidity on Hedera EVM.

> ⚠️ **Testnet USDC:** two different testnet tokens are both called "USDC": `0.0.429274` (Circle) and `0.0.5449` (used by SaucerSwap). Make sure you use the right one for the venue.

Kalshi and Polymarket are used **only as price data**: the consensus benchmark and the closing line for scoring. No trades happen there.

---

## Resolution and scoring

- **First print only.** Later revisions are ignored, matching Kalshi's contract terms.
- At release, the official number is captured and its hash is written to HCS.
- `www.bls.gov` blocks automated clients. `api.bls.gov` serves the data but may lag.
- Each forecast is scored with the **Brier score** and **closing line value**, and the scores are logged to HCS.

---

## Setup

> 🚧 Setup instructions will be finalized as the code lands.

### Prerequisites

- Node.js (LTS)
- A Hedera testnet account from [portal.hedera.com](https://portal.hedera.com) (the 10-HBAR faucet isn't enough)
- A NEAR AI Cloud API key (account and billing endpoints are migrating in early December, so set this up early)
- A BLS API key

### Environment

```bash
cp .env.example .env
# HEDERA_ACCOUNT_ID=
# HEDERA_PRIVATE_KEY=
# HCS_TOPIC_ID=
# NEAR_AI_API_KEY=
# BLS_API_KEY=
```

### Run

```bash
npm install
npm run start
```

---

## What we claim (and don't)

- On ForecastBench, top AI systems are roughly level with human superforecasters. Only about 2% of serious entries reliably beat the market price, and all of those are ensembles built over months. **We don't claim to beat the market.**
- Our prior beats a coin flip but only **ties** the plain base rate. We report both numbers.
- With a handful of trades, neither P&L nor closing line value proves skill.
- **What we do claim:** the machinery and the audit trail. Every forecast is provably made before the data, and every decision, including refusals, is on HCS.

---

## Related work

| Project | What it is | How we differ |
|---|---|---|
| **Mimir** | Hedera prediction market with an AI forecasting council, news-trading agent, HCS logs, x402 and ENS names | We target scheduled macro releases with a backtested statistical prior |
| **Sentinel** | Hedera trading agent with an HCS log; uses rules, not AI, for trade decisions | AI jury with capped adjustments on top of a statistical prior |
| **Olas** | Prediction-market trading agents in production since 2023 | Pre-release commitments with honest public scoring |

**Our differentiation:** forecasts committed before scheduled government data releases, with a backtested statistical prior and honest scoring. As far as we know, nobody else is focused on scheduled macro releases.

---

## License

TBD
