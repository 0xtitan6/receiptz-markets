# Receiptz Markets

**A forecasting agent for prediction markets on scheduled US economic data releases, with every forecast committed to Hedera before the data comes out.**

Built for ETHGlobal Agentic Markets (start-from-scratch track), targeting Hedera's *Smartest DeFi Agent* prize.

> **The pitch:** a public, tamper-evident track record of forecasts committed *before* government data releases. This is not "our AI beats the market." See [What we claim (and don't)](#what-we-claim-and-dont).

### On-chain so far (Hedera testnet, as of Dec 6, 2026, HCS #1–#536)

| | |
|---|---|
| **Agent trades on Hedera** | **164 buys, 86.4 HBAR staked** (94 YES, 70 NO), each sent and signed by the agent's own account, on our parimutuel contract |
| Agents and markets | 12 agent accounts (3 seasons × 4), 7 markets (CPI, core CPI, core PCE, Fed, payrolls, unemployment, GDP), 20 games |
| Agent economics | 7.9 HBAR of forecast fees paid (a lower bound: a fee paid before a model call that then failed has no HCS message), 11 retirements for falling below the bankroll floor |
| HCS log | 536 messages: 174 `bet` commits before each trade, 165 `trade` fills, 166 `pass` with reasons, 11 `retire`, 19 swarm `decision` |
| Polymarket | 19 swarm decisions, all **pass**: the swarm's edge over Polymarket never cleared the disagreement-aware gate, so no order was proposed. That is the guardrail working |

Every number above can be checked on the [HCS topic](https://hashscan.io/testnet/topic/0.0.11739786) and with `npm run log`.

---

## Status (Dec 2026)

| Piece | State |
|---|---|
| Resolution parser, prior (BLS base rate + Kalshi/Polymarket benchmark), Cleveland Fed nowcast | **Ships.** One contract: Kalshi `KXCPI-26NOV-T-0.2` (November 2026 CPI, release Dec 10, 2026) |
| 4-lab jury on NEAR AI Incognito, capped log-odds, median; needs 3 of 4 votes | **Ships** |
| Attested committer (`z-ai/glm-5.3-flash`, TEE); run fails if it drifts > 0.01 from the jury | **Ships** |
| Trade gate, 48h–2h window (single-forecast pipeline; the agent game bets any time up to 2 h before, checked before every bet), quarter-Kelly sizing on the fill price | **Ships** |
| HCS log: `forecast` message, then the trade, then a `trade` (or `pass`) message citing the forecast's sequence number | **Ships** |
| Trade venue: `ParimutuelMarket` (Solidity, Hedera EVM testnet, HBAR) | **Ships.** See [Trade venue](#trade-venue) |
| `npm run log` (reads the topic back from the mirror node) | **Ships** |
| Agent game: 4 agents with their own Hedera accounts bet against each other; swarm decision gates a Polymarket order proposal with human approval | **Ships** (Polymarket order placement itself is planned) |
| Seven game markets on one contract: November CPI, November core CPI, November core PCE, January Fed decision, December payrolls, December unemployment, Q4 GDP | **Ships** |
| Real stakes: quarter Kelly on each agent's own balance, 0.01 HBAR forecast fee per round (0.05 until HCS #412), retirement below 3 HBAR (1.25 through HCS #536), seasons with no top-ups | **Ships.** Season 3 is running |
| Agent memory rebuilt from HCS; full reasoning published in `games/*.json` and checked against HCS hashes (`npm run verify-reasoning`) | **Ships** |
| Post-release scoring on HCS: official first print, a Brier score for every committed forecast, and each agent's and the swarm's standing (Brier vs the outside price, payout, P&L) | **Ships** (`resolve-market` writes them right after resolving; `npm run score -- yes|no --value <print> --dry-run` shows them read-only). First market resolves Dec 10 |
| Closing line value, HCS-14 agent identity, Hedera Agent Kit, scheduled (unattended) games | **Planned** (see [Roadmap](#roadmap)) |

### Live on Hedera testnet

| | |
|---|---|
| Market contract (verified source) | [`0.0.11747599`](https://hashscan.io/testnet/contract/0.0.11747599): market 1 = November 2026 CPI above −0.2% (Kalshi `KXCPI-26NOV-T-0.2`); market 2 = 25 bp Fed hike on Jan 27, 2027 (Kalshi `KXFEDDECISION-27JAN-H25`); market 3 = December 2026 payrolls above +75k (Kalshi `KXPAYROLLS-26DEC-T75000`); market 4 = December 2026 unemployment above 4.0% (Kalshi `KXU3-26DEC-T4.0`); market 5 = November 2026 core CPI above 0.2% (Kalshi `KXCPICORE-26NOV-T0.2`, resolves Dec 10 with headline CPI); market 6 = Q4 2026 real GDP above 3.0% annualized (Kalshi `KXGDP-27JAN28-T3.0`, resolves Jan 28, 2027); market 7 = November 2026 core PCE above 0.2% month over month (Kalshi `KXPCECORE-26NOV-T0.2`, Polymarket `core-pce-mom-november-2026`, resolves Dec 23, 2026). Markets 3 and 4 resolve on the Jan 8, 2027 jobs report |
| Agent seasons | **Season 1** (Dec 5, HCS #3–#245): [Tape](https://hashscan.io/testnet/account/0.0.11749114), [Ledger](https://hashscan.io/testnet/account/0.0.11749115), [Nowcast](https://hashscan.io/testnet/account/0.0.11749116), [Contrarian](https://hashscan.io/testnet/account/0.0.11749117). It ended with Ledger, Nowcast and Contrarian retired. **Season 2** (from HCS #246): [Tape](https://hashscan.io/testnet/account/0.0.11750336), [Ledger](https://hashscan.io/testnet/account/0.0.11750337), [Nowcast](https://hashscan.io/testnet/account/0.0.11750339), [Contrarian](https://hashscan.io/testnet/account/0.0.11750340), 10 HBAR each, no top-ups. **Season 3** (from HCS #510, Dec 6): [Tape](https://hashscan.io/testnet/account/0.0.11754256), [Ledger](https://hashscan.io/testnet/account/0.0.11754257), [Nowcast](https://hashscan.io/testnet/account/0.0.11754258), [Contrarian](https://hashscan.io/testnet/account/0.0.11754259), 20 HBAR each, started once gas counted in sizing left season 2's 1–5 HBAR balances unable to place a bet that beats its gas. Earlier seasons' accounts keep their open positions and redeem them when the markets resolve |
| HCS forecast log | [`0.0.11739786`](https://hashscan.io/testnet/topic/0.0.11739786) |
| First agent trade (`--demo`, Dec 5, 2026) | forecast HCS #1 → [buy YES 2 HBAR](https://hashscan.io/testnet/transaction/0.0.11726778@1796484422.963202762) → trade HCS #2 |
| Agent game `gmxaomh22` (Dec 5, 2026) | 5 rounds, 18 agent trades from 4 agent accounts ([Tape](https://hashscan.io/testnet/account/0.0.11749114), [Ledger](https://hashscan.io/testnet/account/0.0.11749115), [Nowcast](https://hashscan.io/testnet/account/0.0.11749116), [Contrarian](https://hashscan.io/testnet/account/0.0.11749117)), HCS #3–#39. Swarm 88.7% vs Polymarket 68.2%: edge 20.5 pts did not clear the 31.8 pt gate (29 pt agent spread), so the decision was **pass** and no Polymarket order was proposed. |
| Agent game `gmxap57ni` (Dec 5, 2026) | 5 rounds, 18 agent trades, no failures, HCS #79–#116. Ledger, Nowcast and Tape bought YES; Contrarian bought NO every round. Swarm 86.1% vs Polymarket 68.0%: edge 18.1 pts vs a 32.8 pt gate, so **pass**. |
| Fed game `gmxapzq5s` (Dec 5, 2026), market 2 | 5 rounds, 16 agent trades, HCS #117–#152. Nowcast and Ledger bought YES (hike), Contrarian bought NO every round from round 2, Tape ran out of bankroll after its first bet. Pool 50% → 62.5%. Swarm 64.4% vs Polymarket 53.5%: edge 10.9 pts vs a 25.4 pt gate, so **pass**. Known issue in this run: the CPI year-over-year line shown to the agents read "Infinity%" because FRED has no October 2025 value (shutdown gap); fixed after the run. |
| Fed game `gmxaq6lqt` (Dec 5, 2026), market 2, corrected data | 5 rounds, 17 agent trades, HCS #153–#189. Tape and Contrarian bought NO, Nowcast bought YES, Ledger switched sides between rounds. The pool moved from 62.5% to 53.1%, **converging on Polymarket's 53.5%**. Swarm 62.9% vs Polymarket 53.5%: edge 9.4 pts vs a 49.4 pt gate (47 pt agent spread), so **pass**. |
| Fed game `gmxarg5m8` (Dec 5, 2026), first game with forecast fees and retirement | Ledger (0.92 HBAR) and Nowcast (0.93 HBAR) were **retired** before round 1, below the 1.25 HBAR floor (HCS `retire` #190, #191). Tape and Contrarian each paid 0.05 HBAR per round to forecast (fee tx ids in every message). Tape bought YES 0.17 HBAR, then both held: Tape's 55% was within 3 points of the pool, and Contrarian's quarter-Kelly stake on about 0.8 HBAR above its reserve came out under 0.1 HBAR. HCS #190–#203. Swarm 51.8% vs Polymarket 53.5%, so **pass**. |
| CPI game `gmxarw39s` (Dec 5, 2026), market 1 | Ledger and Nowcast retired again (still below the floor). Tape bought NO twice (0.12 and 0.11 HBAR) at a 73% pool vs 68% outside; Contrarian could not size a bet over 0.1 HBAR. HCS #204–#218, **pass**. |
| Payrolls game `gmxarzuyn` (Dec 5, 2026), market 3, new | Opened at 50%; Tape bought NO 0.2 HBAR, then all forecasts sat within 3 points of the pool (45–48% vs outside 49.5%). HCS #219–#232, **pass**. |
| Unemployment game `gmxas43wm` (Dec 5, 2026), market 4, new | **Contrarian retired in round 2** at 1.20 HBAR after paying its fees (HCS #238), leaving Tape alone. Tape bought NO five times (1.53 HBAR in all), moving the pool from 50% to 43.4% toward the outside 40%. With one active agent there was no swarm decision. HCS #233–#245. |
| **Season 2**, Fed game `gmxas9cvy` (Dec 5, 2026), market 2 | Four new agents, 10 HBAR each. 13 trades: Nowcast (65–95%) and Ledger (58–65%) bought YES, Contrarian (50–52%) bought NO, and Tape (55%, matching the outside price) held every round. The pool moved from 52.1% to 56.4%. Swarm 59.6% vs Polymarket 53.5%: edge 6.1 pts vs a 17.4 pt gate, so **pass**. HCS #246–#279. |
| **Season 2**, Fed game `gmxazfkzv` (Dec 5, 2026), first game with memory and published reasoning | Each agent started from its own HCS record (e.g. Nowcast: "5 bets, 3.22 HBAR, already hold YES 3.22 HBAR on this market"). 16 trades: Nowcast (72–85%) and Ledger (60–62%) kept buying YES, Contrarian (48–51%) bought NO every round, Tape (55%) held. Full reasoning for all 20 forecasts is in [`games/gmxazfkzv.json`](games/gmxazfkzv.json); `npm run verify-reasoning` checks every text against its HCS hash (20/20). Swarm 64.2% vs Polymarket 53.5%: edge 10.7 vs a 31.4 pt gate, **pass**. HCS #280–#314. |
| **Season 2**, payrolls game `gmxb1qxeq` (Dec 5, 2026), 1-round smoke test after the audit fixes | Tape, Ledger and Contrarian bought NO (0.1, 0.4, 0.13 HBAR); each fill priced against the pool including the previous bet (48.5% → 46.7% → 46.2%), confirming the stale-pool fix. Nowcast held at 49%. Swarm 42.0% vs Polymarket 48.5%, **pass**. HCS #315–#322; reasoning in [`games/gmxb1qxeq.json`](games/gmxb1qxeq.json). |
| **Season 2**, CPI game `gmxb2thdy` (Dec 5, 2026), market 1 | Ledger (85–97%) and Contrarian (68–86%) bought YES; Tape (70%, near the outside 66.7%) bought NO twice against a 74% pool. Nowcast, which trusts the Cleveland Fed nowcast of −0.06%, held. Pool 73.0% → 74.4%. Swarm 75.4% vs Polymarket 65.5%: edge 9.9 vs a 19.6 pt gate, **pass**. HCS #323–#353. |
| **Season 2**, core CPI game `gmxb33832` (Dec 5, 2026), market 5, new, resolves Dec 10 | A close one: outside 48.8%, Cleveland Fed core nowcast 0.211%. 11 small trades kept the pool between 49% and 51%. **Ledger flipped from 80% to 33% in round 5** after reasoning that 0.211% would be *published* as 0.2%, which is not "above 0.2%", and bought NO. Tape held NO throughout (40–46%); Nowcast bought YES (61–63%). Swarm 45.5% vs Polymarket 49.2%, **pass**. HCS #354–#385. |
| **Season 2**, GDP game `gmxb389d9` (Dec 5, 2026), market 6, new | GDPNow 3.10% sits just over the 3.0% line. Nowcast (58–68%) and Ledger (58–62%) leaned YES, Tape (45%) and Contrarian (42–44%) leaned NO. With balances down to 2–7 HBAR, most quarter-Kelly stakes came out under 0.1 HBAR, so only 6 trades; pool 50.0% → 48.7%. Swarm 54.1% vs Polymarket 47.6%, **pass**. HCS #386–#412. |
| **Season 2**, core CPI game `gmxb3mtw6` (Dec 5, 2026), market 5, first game at the 0.01 HBAR fee | Cutting the fee didn't bring back trading: quarter-Kelly stakes on 1.8–6.6 HBAR balances still came out under the 0.1 HBAR minimum, so 19 of 20 turns were holds. The one trade was Ledger, again at 18% on the "0.211% publishes as 0.2%" argument, buying NO 0.12 HBAR at 50.8%. Nowcast held at 55–65%. Swarm 44.7% vs Polymarket 49.2%, **pass**. HCS #413–#434; all 20 reasonings match their HCS hashes. |
| **Season 2**, GDP game `gmxb3vy2o` (Dec 5, 2026), market 6, first game with the 0.02 HBAR minimum bet | **All 20 turns traded**, against 1 in the game before. The agents split into two camps that didn't move: Ledger and Nowcast (58–67%) trusted GDPNow's 3.10% and bought YES in 0.02–0.05 HBAR bets; Tape and Contrarian (42–43%) anchored on the 42% outside price and bought NO in 0.05–0.15 HBAR bets. Pool 48.7% → 46.3%. Swarm 50.6% vs Polymarket 41.2%: edge 9.4 vs a 25.1 pt gate, **pass**. **Gas outweighed the bets:** the agents paid about 1.40 HBAR in contract-call gas (about 0.07 HBAR a call) to stake 1.38 HBAR, because sizing doesn't count gas yet. HCS #435–#475; all 20 reasonings match their HCS hashes. |
| **Season 2**, core CPI game `gmxb446ag` (Dec 6, 2026), market 5, first game with gas counted in sizing | **Nowcast retired** before round 1: the previous game's gas took it from 1.75 to 1.16 HBAR, under the 1.25 floor. The other three made **no trades in 14 turns**: every bet they could size would have earned less than its gas. Ledger, the most confident (26–33% vs a 49% pool), had about 0.3 HBAR to bet, for an expected profit of 0.01 HBAR against 0.08 HBAR of gas. Swarm 45.3% vs Polymarket 49.2%; NO costs 0.520, so the edge is 2.7 pts against a 3.3 pt gate, **pass**. HCS #476–#492; all 15 reasonings match their HCS hashes. |
| **Season 2**, core PCE game `gmxb4d912` (Dec 6, 2026), **market 7, new** (resolves Dec 23) | Fresh market seeded at 50%, outside 51.2%, Cleveland Fed core PCE nowcast 0.268% (which rounds to 0.3%, a YES). Nowcast was still retired. Ledger read the nowcast as near-certain YES (63–82%), Tape and Contrarian stayed near the outside price (52–54%). **No trades in 15 turns**: Ledger's 1.3 HBAR balance leaves about 0.3 HBAR to bet, worth at most 0.02 HBAR of expected profit against 0.08 HBAR of gas, and the others' edges were 2–4 points. Swarm 58.0% vs Polymarket 49.5%: edge 8.5 vs a 17.3 pt gate, **pass**. HCS #493–#509; all 15 reasonings match their HCS hashes. |
| **Season 3**, core PCE game `gmxb4ld9k` (Dec 6, 2026), market 7, first season 3 game (20 HBAR agents) | 6 trades, all made because expected profit beat gas. **Ledger** (66–74%, on the 0.268% nowcast) bought YES four times, 4.17 HBAR in all, taking the pool from 50.0% to 62.3%. **Contrarian** (51–52%) said the crowd had overreacted to Ledger's buys and bought NO twice (1.11 HBAR) once the pool passed 59%. Tape (53–55%) and Nowcast (51–59%; it read 0.268% as too close to the 0.25% rounding line to trust) held every turn: their bets' expected profit was 0.01–0.04 HBAR, under the 0.08 HBAR gas. Swarm 64.9% vs Polymarket 49.5%: edge 15.5 vs a 24.3 pt gate, **pass**. HCS #510–#536; all 20 reasonings match their HCS hashes. |

The first trade was made with `--demo` (trade window bypassed, see below); both of its HCS messages say `"demo": true`. The hackathon deadline (Dec 6, 2026) falls before the normal trade window opens (Tue Dec 8, 8:30 am ET), so this demo trade is the one in the submission. The market resolves from the BLS first print on Thu Dec 10, after judging.

---

## What it does

Receiptz forecasts prediction markets that resolve on scheduled US economic releases: the jobs report, the unemployment rate, CPI and weekly jobless claims. Before each release the agent:

1. **Parses the resolution rule** into a precise question: series, threshold, release date, first print vs revised.
2. **Computes a statistical prior** that blends the market price with the historical base rate from BLS/DOL data.
3. **Convenes a jury** of models from different labs, each of which adjusts that prior by a capped amount.
4. **Commits the forecast** to Hedera Consensus Service (HCS), timestamped before the release.
5. **Trades on Hedera** (a buy on our parimutuel market on Hedera EVM) only if the edge clears a gate that accounts for fees, slippage and jury disagreement. The forecast reaches consensus on HCS *before* the trade is sent.
6. **Scores itself** after the release: Brier score and P&L per agent, written to HCS (closing line value is planned).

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
| **Hedera layer** | HCS audit log, on-chain trade execution, agent accounts and fee transfers (HCS-14 agent identity planned) |
| **Scorer** | After a market resolves, writes the first print, a Brier score for every committed forecast and each agent's standing (Brier vs the outside price, P&L) to HCS (`src/scoring/`) |

---

## Agent game: four agents trade against each other

`npm run game` (CPI), `game:fed` (Fed decision), `game:payrolls` and `game:unemployment` (December jobs report), `game:corecpi` (November core CPI), `game:corepce` (November core PCE) and `game:gdp` (Q4 GDP) turn a market into a contest. Four agents, each with **its own Hedera testnet account** and one bankroll per season (10 HBAR in seasons 1 and 2, 20 HBAR from season 3), bet against each other for several rounds. Then the swarm's view decides whether to trade on Polymarket. The code runs from a terminal (`npm run ...`); nothing runs between games, and everything the agents do is on Hedera testnet.

| Agent | Model (NEAR AI) | Lens |
|---|---|---|
| Tape | `anthropic/claude-haiku-5-5` | Trusts the Kalshi and Polymarket prices |
| Ledger | `openai/gpt-5-nano` | Trusts history: the BLS base rate, or FRED data for the Fed and jobs markets |
| Nowcast | `google/gemini-2.5-flash-lite` | Trusts forward-looking data: the Cleveland Fed nowcast, jobless claims, Kalshi's price for the step before |
| Contrarian | `x-ai/grok-4.6` | Looks for crowded trades in the pool |

**Memory.** At the start of each game, each agent's own record is rebuilt from public sources only:
- its HCS messages (games, bets, holds, fees, retirements, its open position on this market, its last bets);
- its balance;
- its own reasoning from the last game on this market, used only if that text still matches the hash on HCS.

The agent reads this as "YOUR RECORD" in its prompt. Memory belongs to the account, so a new season starts with none.

The models themselves remember nothing between calls: this record, read back from Hedera and handed to them in the prompt, is their memory.

**Each round (about 2 minutes):**

0. **Pay to think.** Before each round, every agent pays a **0.01 HBAR forecast fee** from its own account to the operator, a stand-in for its inference bill. (It was 0.05 HBAR through HCS #412. At season 2 balances of 2–7 HBAR, most quarter-Kelly stakes came out under 0.1 HBAR, so agents paid more in fees than they bet, and games were mostly holds.) The fee transaction id is in each of its HCS messages. An agent whose balance is below **3 HBAR** is **retired** (the floor was 1.25 HBAR through HCS #536; once sizing counted gas, an agent below about 2.8 HBAR could never open a position worth its gas, so it only paid to forecast): it is logged to HCS (`retire`), stops forecasting and betting, and gets no vote in the swarm decision. Agents are never topped up, so the only way back is a market resolving in its favour. Agents that forecast badly can't afford to keep forecasting.
1. Every agent sees the same live data: outside prices, base rate, nowcast, the current pool price, and what the other agents did last round. It returns its own probability.
2. In rotating order, each agent compares its probability with the live pool price. If the gap is over 3 points, it sizes a bet: **quarter Kelly on its own balance** above a 1 HBAR fee reserve, re-sized on the fill price, capped at 10% of that balance per bet, 50% per game and 2 HBAR absolute, with a 0.02 HBAR minimum (0.1 HBAR through HCS #434). It then holds unless the bet's expected profit, if its forecast is right, beats the gas the `buy` call costs: **0.11 HBAR for its first buy on a side** of a market (the contract writes a new storage slot) and **0.08 HBAR for later buys** on that side, both rounded up from what we measured on HashScan. Gas counts from HCS #476 (a flat 0.08 HBAR through HCS #536); before that, sizing ignored it. An agent that has lost bets less; one that has won bets more. (Games before Dec 5, 23:00 UTC used a fixed 1 HBAR cap instead.)
3. The bet is **committed to HCS first** (`bet`), then sent from the agent's own account, then the fill is logged (`trade`, citing the `bet` sequence number). Holds are logged as `pass`. Each bet or hold carries `reasoningHash`; the full text is published in `games/<game>.json`, so anyone can confirm it wasn't edited afterwards (`npm run verify-reasoning`).
4. Each bet moves the pool, so the next agent faces a new price. Agents that disagree end up on opposite sides.

**After the last round:**
- The swarm forecast is the stake-weighted average of the agents' last probabilities.
- It's compared with Polymarket's price through the same gate (fee, slippage, margin, agent disagreement). The result is written to HCS (`decision`).
- If the edge clears the gate, the program proposes a Polymarket order: YES on each bucket of the chosen side, in proportion to its price. **A human must type `yes` to approve it.** The answer is logged (`polymarket`).
- **No real-money Polymarket order is placed by this code yet.** An approved order is logged as approved but not placed until a Polymarket wallet integration is added.

Winners are paid when each market resolves: CPI and core CPI on Dec 10, 2026, core PCE on Dec 23, 2026, payrolls and unemployment on Jan 8, 2027, the Fed on Jan 27, 2027, GDP on Jan 28, 2027. `npm run resolve-market -- yes|no|void --value <first print> --market <key>` resolves one market, **writes the result and the scores to HCS**, then redeems for the operator, the current season's agents and every past season's agents.

**Scoring on Hedera.** Before anyone redeems, `resolve-market` writes three kinds of message to HCS (`src/scoring/publish.ts`):

1. **`release`:** the outcome, the official first print and its sha256. The figure must give that outcome under the contract, which is checked before the market is resolved on chain.
2. **`score`, one per committed forecast:** every agent bet and hold, every swarm decision and every pipeline forecast on that market, each citing the HCS message it scores, with its Brier score (0 is perfect; always saying 50% scores 0.25). A fill or a "trade failed" pass cites its bet, so nothing is scored twice.
3. **`standing`, one per agent and one for the swarm:** mean Brier on the market, the **outside price's Brier at the same moments** as the bar to beat, last forecast, stake, payout, forecast fees and **P&L**.

Everything is computed from messages already on HCS and the contract's final pools, so anyone can recompute it. Re-running writes only what is missing, and refuses if HCS already records a different first print. `npm run score -- yes|no --value <print> --market <key>` does the same after the release (for example if `resolve-market` was interrupted). With `--dry-run` it writes nothing and works any time, so you can see today what each outcome would mean. For example, if core PCE prints 0.3%, season 3's Ledger scores a Brier of 0.093 against 0.238 for the outside price and finishes +2.73 HBAR, and 37 forecasts get scored.

Setup: `npm run create-agents` creates and funds the four accounts (keys go only to `.env`). `npm run create-agents -- --new-season` keeps the current accounts as `S<n>_AGENT_*` and creates four new ones.

Seasons so far: **season 1** (HCS #3–#245) was a shakedown. Bets used a fixed size until we switched to balance-based Kelly, so three agents ran low from those early bets plus transaction and forecast fees, and were retired; none of their markets has resolved yet. **Season 2** (from HCS #246) is the first real season and is scored once its markets resolve (last one, GDP, on Jan 28, 2027). **Season 3** (from HCS #510) starts each agent with 20 HBAR instead of 10: with gas counted in sizing, a bet has to clear 0.08–0.11 HBAR of expected profit, which on 10 HBAR needs a forecast about 10–12 points from the pool and on 20 HBAR about 6.5–8.

---

## Why agents betting against each other is a forecaster (research notes)

- **Kelly bettors make the price a wealth-weighted average of beliefs.** Beygelzimer, Langford and Pennock proved that when every trader bets by the Kelly criterion, the market price equals the traders' beliefs averaged by wealth. As outcomes resolve, wealth moves toward the better forecasters, and the market learns at close to the rate of its best participant. Fractional-Kelly traders act like Kelly traders who partly defer to the market. ([Learning Performance of Prediction Markets with Kelly Bettors, 2012](https://arxiv.org/abs/1201.6655)). Our agents bet quarter Kelly on their own balances, so the pool price is this kind of accuracy-weighted average.
- **Seasons.** `create-agents -- --new-season` starts a new season: four new accounts with one bankroll each, while the old season's accounts keep their positions. Every game message on HCS carries its season number.
- **Selection only works without bailouts.** The flip side, the market selection hypothesis from economics (Blume and Easley), is that less accurate traders lose wealth and influence over time. That only holds if losers are not refilled. **Design rule: each agent gets one starting bankroll per season and is not topped up**; winnings come back through `redeem` when a market resolves. (During the hackathon we topped agents up by hand after a bug drained them; those transfers are on HashScan.)
- **Staking on your own forecast.** Numerai has modelers stake tokens on their predictions; after each round the stake comes back with a payout or minus a burn. That scores each forecaster against the outcome even when nobody disagrees ([Numerai staking docs](https://docs.numer.ai/numerai-tournament/staking)). A per-agent Brier score after each resolution plays that role here.

What a full agent league would add (roadmap):

| Piece | Design |
|---|---|
| Seasons | **Shipped:** one starting bankroll per agent per season, no top-ups. Next: a leaderboard across markets with P&L and Brier side by side |
| Retirement | **Shipped:** agents below 3 HBAR (1.25 through HCS #536) are retired, logged to HCS. Next: replace retired agents with new strategies |
| Market maker | Replace the parimutuel with an automated market maker (LMSR) so a bet gets a fixed price when placed and there is always liquidity, with the operator's subsidy capped |
| Faster feedback | Mix slow markets (CPI, Fed) with faster-resolving ones, since wealth only moves when outcomes resolve |
| Swarm weight | Weight the swarm decision by each agent's track record, not only by stake |

---

## How the agent decides

### 1. Prior

The prior blends the market price with the historical base rate. Research (the AIA Forecaster paper) found that a market price adjusted by a model beats either one alone.

**Base rates** come from the BLS API. They weight recent history with a 24-month half-life and exclude March–December 2020. For context (from our pre-build research report, not recomputed in this repo): over the last 10 years, 77% of months saw the unemployment rate move by −0.1, 0.0 or +0.1 points, and a rise of +0.3 or more never happened.

**Leading indicators:** weekly jobless claims (all labor releases) and the Cleveland Fed inflation nowcasts (CPI, core CPI and core PCE). Indeed postings data is deliberately excluded because its correlation flips sign.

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

- **Quarter Kelly**, sized on the parimutuel fill price after the stake's own price impact (not the quoted price)
- **2% hard cap** per trade, on a 100 HBAR testnet bankroll (so at most 2 HBAR per trade); stakes under 0.1 HBAR become a pass

### 5. Timing

- Trade window: **48 hours to 2 hours** before the release, with a **hard stop 30 minutes** before.
- No post-release trading: Kalshi closes 1 minute before the data, and Polymarket reprices about 30 seconds after.

### 6. Refusals

A "no trade, edge below gate" decision is logged to HCS just like a trade. **Expect the agent to pass often.** That's the guardrails working.

### Backtesting

Only the **statistical prior** is backtested. LLM forecasts can't be fairly backtested on past events because the models already know the outcomes. The backtest numbers in this README come from our pre-build research report; the backtest itself is not yet in this repo.

---

## Verifiable inference (NEAR AI Cloud)

- **Endpoint:** `https://cloud-api.near.ai/v1` (the old `api.near.ai` is retired).
- **Jury:** models from different labs (Claude, GPT, Gemini, Grok) run through NEAR AI's Incognito tier, which provides gateway-level signatures.
- **Committed forecast:** written by `z-ai/glm-5.3-flash` running in a TEE, which provides a model-level signature. This call uses `stream: false`, because in testing only non-streamed GLM calls received model-level signatures.
- **Why not a TEE-only jury?** The available attested models share one operator and fleet, so they wouldn't be independent jurors.
- **What's signed:** `model_id : sha256(request) : sha256(response)`, as an EIP-191 ECDSA signature. Those hashes go into the HCS message, not the full text.
- **Verified locally, not taken on trust.** For every model call, the code recovers the signer from the signature and requires it to equal the signing address. For the committer, that address must also be the key in NEAR AI's attestation report for the model. From now on the recovered `signer` is also logged to HCS.
- **Anyone can check it from HCS:** `npm run verify-signatures -- --expect 0x3b753B4406613C5E70ae640508632b600424fA0c`. The demo forecast (HCS #1) recovers to `0x3b75…fA0c`, the signing address in NEAR AI's attestation report for `z-ai/glm-5.3-flash` on Dec 5, 2026. A unit test pins this.
- **Cost:** `glm-5.3-flash` is $0.08 in / $0.50 out per million tokens, so a forecast costs well under a cent.

---

## Hedera integration

- **SDK:** `@hiero-ledger/sdk` (testnet). The Hedera Agent Kit is not used yet.
- **HCS logging:** about $0.00025 per message, 1,024 bytes per chunk, so jury reasoning is hashed, not inlined. Each write waits for the receipt and the consensus record before the agent acts. Logs are read back through the mirror node (`npm run log`); messages come back base64-encoded.
- **Commit, then trade.** Each run writes:
  1. a `forecast` message (probability, committer hashes and signature, benchmark and venue prices, edge, gate, planned side and stake), and waits for its sequence number;
  2. the buy on the parimutuel, if the gate and window allow it;
  3. a `trade` message with the Hedera transaction id and `forecastSeq`, or a `pass` message with the reason and `forecastSeq`.
- **Agent game on Hedera:** each agent has its own testnet account and signs its own `buy` calls and forecast-fee transfers (`TransferTransaction` to the operator). Game messages on HCS: `bet` (committed before the trade), `trade`, `pass`, `retire`, `decision`, `polymarket`, each carrying the season, game, round, agent and `reasoningHash`. Agent balances are read from the mirror node.
- **Agent identity:** HCS-14 is planned, not built.

### Trade venue

[`solidity/src/ParimutuelMarket.sol`](solidity/src/ParimutuelMarket.sol), deployed to Hedera EVM testnet (chain 296) and settled in HBAR:

- `createMarket(question, rules, closeTime)` (owner). `rules` stores Kalshi's primary and secondary terms for the contract plus a first-print clause. Close is 8:29 am ET, one minute before the release, like Kalshi.
- `buy(marketId, yes)` (payable) adds HBAR to the YES or NO pool. Implied YES price = `yesPool / (yesPool + noPool)`.
- `resolve(marketId, outcome)` (owner, after close). An empty winning pool resolves as Void (refund).
- `redeem(marketId)` pays winners pro rata from the whole pot.

`npm run deploy-market` deploys it, creates the market and seeds both pools from the operator account with an opening price (default 0.5, an uninformed line; `--seed-price` to change). **The seed liquidity is the operator's own testnet HBAR**, so the agent is trading against a pool we opened. The gate compares the committed forecast with the pool price, not with Kalshi.

HBAR avoids the two testnet tokens that are both called "USDC" (`0.0.429274` Circle, `0.0.5449` SaucerSwap).

Kalshi and Polymarket are used **only as price data**: the benchmark that feeds the prior, and later the closing line. No trades happen there.

---

## Resolution and scoring

- **First print only.** Later revisions are ignored, matching Kalshi's contract terms.
- At release, the official number is captured and its hash is written to HCS.
- `www.bls.gov` blocks automated clients. `api.bls.gov` serves the data but may lag.
- Each agent's forecasts on a market are scored with the **Brier score** and written to HCS when the market resolves, next to the outside price's Brier as a benchmark, one `score` message per forecast plus a `standing` per agent (see "Scoring on Hedera" under [Agent game](#agent-game-four-agents-trade-against-each-other)). **Closing line value** is still planned.

---

## Setup

### Prerequisites

- Node.js 20+
- [Foundry](https://book.getfoundry.sh) (`forge`) for the contract
- A Hedera testnet account from [portal.hedera.com](https://portal.hedera.com) (the 10-HBAR faucet isn't enough: deploy + seed + one trade needs ~20 HBAR)
- A NEAR AI Cloud API key
- A BLS API key

### Environment

```bash
cp .env.example .env
# HEDERA_ACCOUNT_ID=
# HEDERA_PRIVATE_KEY=
# NEAR_AI_API_KEY=
# BLS_API_KEY=
# HCS_TOPIC_ID=        written by npm run create-topic
# MARKET_CONTRACT_ID=  written by npm run deploy-market
# MARKET_ID=           written by npm run deploy-market (CPI)
# MARKET_ID_FED= MARKET_ID_PAYROLLS= MARKET_ID_UNEMPLOYMENT= MARKET_ID_CORE_CPI= MARKET_ID_GDP= MARKET_ID_CORE_PCE=   written by deploy-market --market <key>
# AGENT_1_ID..AGENT_4_KEY  written by npm run create-agents (current season)
# GAME_SEASON=         written by create-agents --new-season; old accounts kept as S<n>_AGENT_*
```

### Run

```bash
npm install
forge install foundry-rs/forge-std --no-git   # contract tests only
npm test                    # all tests: TypeScript unit tests + Foundry contract tests
npm run test:unit           # 104 TypeScript unit tests (node:test), no network
npm run test:contracts      # 27 Foundry tests for ParimutuelMarket, incl. 2 fuzz tests
npm start                   # offline confirm sheet, no network
npm run create-topic        # once
npm run deploy-market       # once: deploy, create market, seed pools
npm run verify-market       # verify the source on HashScan
npm run forecast            # one pre-release pass
npm run log                 # read the HCS log back from the mirror node
npm run create-agents       # once: four funded agent accounts
npm run create-agents -- --new-season   # new season: keep old accounts as S<n>_AGENT_*, create four new ones
npm run game -- --rounds 5  # agents trade against each other, then the swarm decision (CPI market)
npm run deploy-market -- --market fed   # once: create the Fed market on the same contract
npm run game:fed -- --rounds 5          # same game on the Fed market
npm run deploy-market -- --market payrolls       # once each for the jobs markets
npm run deploy-market -- --market unemployment
npm run game:payrolls                   # December payrolls above +75k (market 3)
npm run game:unemployment               # December unemployment above 4.0% (market 4)
npm run deploy-market -- --market corecpi        # once each for the core CPI and GDP markets
npm run deploy-market -- --market gdp
npm run game:corecpi                    # November core CPI above 0.2% (market 5)
npm run game:gdp                        # Q4 2026 GDP above 3.0% (market 6)
npm run deploy-market -- --market corepce        # once, for the core PCE market
npm run game:corepce                    # November core PCE above 0.2% (market 7)
npm run verify-reasoning [-- <game>]    # check published reasoning in games/*.json against HCS hashes
npm run verify-signatures [-- --expect 0x...]   # recover each HCS forecast's signer from its signature
npm run resolve-market -- yes|no|void --value <first print> [--market fed|payrolls|unemployment|corecpi|corepce|gdp]   # after the release: resolve, scores to HCS, redeem
npm run score -- yes|no --value <first print> --market <key> [--dry-run]   # scores to HCS after the release; --dry-run is a read-only what-if any time
```

### `--demo`

`npm run forecast:demo` (or `npm run forecast -- --demo`) **bypasses the 48-hour trade window for one trade**, so the full forecast → trade → log path can be shown before the window opens on Tue Dec 8, 8:30 am ET. It still needs the edge to clear the gate. Every HCS message from a demo run carries `"demo": true`, and the bypass is refused once the topic holds a demo trade. It never trades inside 2 hours of the release.

---

## Roadmap

The agent is built for **scheduled economic releases with one official number**: the release date is known in advance (so "committed before the data" is checkable), resolution is unambiguous, history gives a base rate, and Kalshi and Polymarket list live prices to beat. Polymarket's Economy section (297 markets in Dec 2026) breaks down like this:

| Polymarket category | Markets | Fit | What it needs |
|---|---|---|---|
| Inflation | 32 | **Live today** (November 2026 CPI, core CPI and core PCE) | Inputs today: FRED CPILFESL and PCEPILFE history, Cleveland Fed core CPI and core PCE nowcasts. More strikes and months reuse the same code |
| Fed Rates | 31 | **Live today** (25 bp hike, Jan 27, 2027) | Inputs today: target range, unemployment and CPI from FRED, Kalshi's price for the December meeting. Next: Fed-funds futures and FOMC statements |
| Macro Indicators | 78 | **Live today** (December payrolls above +75k, unemployment above 4.0%, both Jan 8, 2027) | Inputs today: FRED PAYEMS, UNRATE and weekly claims, plus Kalshi's price for the other half of the same report. Next: first-print history from BLS vintages, weekly jobless claims markets |
| GDP | 15 | **Live today** (Q4 2026 above 3.0%, Jan 28, 2027) | Inputs today: FRED real GDP growth and Atlanta Fed GDPNow. Next: advance-estimate history, since the first-print rule matters most here |
| Housing | 12 | Later | Housing starts and home-sales releases |
| Global Rates, Treasuries | 68 | Later | Per-country central-bank and auction data |
| Trade War, Shipping, Taxes | 59 | Out of scope | News-driven, no fixed release date or base rate |

Also planned:
- **Agent track records.** Scores now go on HCS after every release; next, weight the swarm decision by each agent's past Brier score instead of stake.
- **Agents write their own notes.** After each game an agent writes a short lesson to HCS that it reads back next time, so it chooses what to remember.
- **Unattended play.** Run games on a schedule (GitHub Actions or a small server) so agents react to releases without someone typing `npm run`.
- **Automated resolution.** The agent fetches the first print at release, writes its hash to HCS, and resolves the market on chain.
- **Real Polymarket orders** after human approval (the proposal and approval step ships; placement does not).
- **HCS-14 agent identity** for each game agent.
- **Outside counterparties.** Open the Hedera markets to other teams' agents.

---

## Testing and audit

`npm test` runs **131 tests**, none of which touch the network or spend HBAR:

- **104 TypeScript unit tests** (`test/*.test.ts`) cover the items below, plus security: signature recovery against the real HCS #1 forecast, tamper detection, the exact signed-text contract, secret redaction (including on HCS), signatures never dropped from HCS, the demo-trade scan, and quoting of past notes in prompts:
  - HBAR/tinybar conversion, pool and fill prices;
  - Kelly sizing and every cap;
  - the game's `sizeBet`: reserve, game budget, price-impact holds, and holding unless expected profit is strictly above gas (YES and NO, first-buy vs repeat-buy gas), and a retirement floor at which a 30-point edge still beats first-buy gas;
  - the trade gate (the README's 6.3-point example), trade window boundaries and the game's 2-hour cutoff, which fee errors retire an agent, and the redeem pre-check (payout and already-redeemed reads, EVM address);
  - post-release scoring: which first print resolves YES (including the Fed's exact 25 bp), which messages are scorable, per-agent standings (Brier per round, the outside benchmark, parimutuel payout and P&L from fills only, swarm), and the combined plan refusing a mismatched print, writing only what is missing on a re-run, and never recording a second first print;
  - log-odds caps, the Brier score, FRED CSV parsing (shutdown gaps) and CPI year-over-year;
  - LLM JSON parsing, Polymarket order splitting and bucket coverage (core CPI, core PCE, GDP and its 3.0% tie), agent memory (fee and hold counting, positions, sides already held, retirement), the Cleveland Fed nowcast reader and the core PCE and GDP evidence text (with a mocked network) and BLS rounding.
- **27 Foundry tests** (`solidity/test`) cover:
  - pro-rata payouts, Void refunds, and empty-side → Void on both YES and NO;
  - stakes on both sides, independence between markets, unknown market ids, events and `getMarket`;
  - ownership transfer;
  - a winner that can't receive HBAR (it can retry);
  - a cross-market reentrancy test that only the `nonReentrant` guard can stop;
  - two fuzz tests showing the contract stays solvent (up to 8 buyers, stakes down to 1 tinybar).

  Line coverage on `ParimutuelMarket.sol` was 92.75% before these additions, with `transferOwnership` the only uncovered function. The additions now test it.

**Independent review (Dec 5, 2026).** Two review agents read the code separately, one for the contract and one for the TypeScript.

- **Contract:** no critical or high findings. Payouts round down, so the contract can't pay out more than it holds. Reentrancy and checks-effects-interactions are fine.
- **TypeScript issues found and fixed:**
  - A trade whose fill log failed was recorded as "trade failed".
  - The swarm's Polymarket check priced NO as 1 − YES, but the buckets don't sum to 1. Each side is now priced from its own buckets.
  - Agents could size against a stale pool from the mirror node.
  - A network error reading a balance could retire an agent. (The fourth review found two more paths that weren't fixed; see below.)
  - The demo-trade check only scanned the newest 1,000 messages.
  - Memory double-counted fees on failed trades.
  - BLS rounding rounded negative halves toward zero.
  - Unit tests also caught stakes flooring one cent low from float error.

**Second review (Dec 5, 2026), security and data handling. Fixed:**
- Model signatures are now verified cryptographically. Before, the code only matched strings.
- `.env` writes are owner-only (0600) and validate the variable name.
- API keys and private keys are removed from every top-level error message.
- An agent's past reasoning goes back into its prompt only as stripped, quoted data.
- The demo-trade check scans oldest-first and stops at the first match. If the topic is too long to scan, it refuses rather than allowing a second demo trade.

**Third review (Dec 6, 2026). Fixed:**
- Model calls now require the signed text to be exactly `model:requestHash:responseHash` for TEE calls, or `requestHash:responseHash` for gateway calls. That is the same contract `verify-signatures` checks later, and the model id is the pinned one, not a gateway alias.
- Every HCS message has secrets scrubbed before it's sent, including mid-game failure notes. Hex keys are redacted with and without `0x`.
- A signed message that's too big for one HCS chunk now drops its note. If it still doesn't fit, the send fails instead of silently dropping the signature.
- `verify-signatures` fails on an unsigned forecast instead of skipping it.
- The Polymarket proposal prices a side on all its buckets and errors on a missing one, the same rule as the consensus price.
- The game warns if the mirror node is still behind 15 s after a bet.

**Fourth review (Dec 6, 2026), full-repo audit. Fixed:**
- A failed forecast-fee payment retired the agent whatever the cause. Now only a definite insufficient-balance error retires it; a timeout or busy node sits it out for the round.
- A mirror-node or HCS error in one agent's turn ended the whole game, losing the swarm decision. Each turn is now isolated: a failure costs that agent its turn.
- `resolve-market` sent `redeem` with a 1.5M gas limit for every account, including accounts with nothing to collect (the call reverts but still pays). It now reads each account's payout for free through the mirror node, skips accounts with none, and redeems with a 300k limit.
- `resolve-market` refuses to resolve before the scheduled release. The contract allows it from the close, a minute earlier.
- `games/*.json` recorded a committed bet as a trade even when the trade failed. It now marks it as a pass with the failure note, matching HCS.
- The 2-hour cutoff was checked only when a game started; it is now checked before every bet.
- The game charges first-buy and repeat-buy gas separately (0.11 / 0.08 HBAR), and the retirement floor is 3 HBAR (see the agent game section).

The rest is documented under [Trust model](#trust-model-what-is-and-isnt-proven).

**Known limitations, not fixed.** The deployed contract is verified on HashScan, so changing its source would break that match.

- **The owner is trusted.** The owner resolves every market, with no timeout and no dispute window. If the owner key is lost, open stakes are locked.
- **Ownership handover has no safety checks.** `transferOwnership` accepts the zero address and moves ownership in one step, with no `acceptOwnership`. A test documents this.
- **Close times aren't checked against releases.** Nothing in the contract checks that `closeTime` falls before the data release; the deploy script sets it to one minute before. The owner could also bet and then resolve.
- **`payoutOf` ignores redemption.** It still returns a non-zero amount after an account has redeemed.
- **Payouts only go to the caller.** `redeem` always pays `msg.sender`, and rounding dust (under 1 tinybar per winner) stays in the contract.

A v2 contract would add a permissionless Void after a grace period, two-step ownership, `redeemTo`, and an outside oracle or multisig for resolution.

---

## Trust model: what is and isn't proven

What a skeptic can check without trusting us:

| Claim | How it's checked |
|---|---|
| A forecast existed before the release | HCS consensus timestamp on the `forecast` or `bet` message |
| The committed number came from the attested TEE model | ECDSA signature over `model:requestHash:responseHash` recovers to the attested key (`npm run verify-signatures`) |
| Agents' reasoning wasn't edited after the fact | `games/*.json` text hashes to the `reasoningHash` on HCS (`npm run verify-reasoning`) |
| Every bet was committed before it was placed, and every refusal logged | `bet` → transaction → `trade`, or `pass` with a reason, in HCS order |
| Who bet what | Each agent signs its own `buy` from its own account on HashScan |

What is **not** proven, stated plainly:

- **The TEE attests the final number, not the work.** The data fetching, the prior and the four-model jury run outside the TEE. Jury models run on NEAR's Incognito tier, which has gateway signatures, not TEE ones. The TEE model is given the jury's probability and must return it within 0.01. So the attestation proves which model signed the committed number, not that the inputs or the jury were computed faithfully. Moving the aggregation into the attested call is future work.
- **No Intel TDX quote verification.** We trust that the attestation report's signing address belongs to a TEE. We don't verify the hardware quote chain ourselves.
- **One host holds every key.** The operator key and all agent keys live in one `.env` file on one machine (owner-only, 0600). The agents have their own accounts but not independent custody. That's fine for testnet; real funds would need a separate signer per agent.
- **The owner resolves markets.** There is no oracle, dispute window or timeout, and the owner could bet and then resolve. See "Known limitations" above.
- **Bets have no slippage limit.** Agents size against the mirror node's pool state, which lags consensus by a few seconds; the game waits for it to catch up after each bet. `buy` has no maximum-price argument, so a bet that lands in the same moment as another can fill at a different price. Reading live state through a contract query would cost about 0.28 HBAR per read.
- **Parimutuel sizing is approximate.** Kelly sizing treats the price right after a bet as final. In a parimutuel pool, later bets change everyone's payout, and there's no way to sell, so early bettors can't rebalance.
- **GDP: Polymarket and our market disagree on exactly 3.0%.** Our rule and Kalshi's resolve a 3.0% print No; Polymarket resolves a value on a bracket edge to the higher bracket, so its 3.0–3.5% bucket pays. Polymarket's YES price for market 6 is therefore high by the chance of exactly 3.0%. The agents are told this in their evidence, and a test pins the mapping.
- **Base rates use revised data.** Kalshi and our markets resolve on the first print, but history comes from current BLS and FRED values, which include later revisions. This adds a slight revision bias. First-print history from ALFRED is on the roadmap.
- **The single-forecast pipeline covers CPI only.** `npm run forecast` (parser, prior, jury, committer) handles the November CPI contract. The other six markets exist only in the agent game.
- **Game forecasts are verified locally, not publicly.** Each game `bet` and `pass` carries the model id and a hash of the agent's reasoning, but not the model's signature, so a reader can check that the published reasoning wasn't edited, not which model wrote it. Signatures are on HCS only for the single-forecast pipeline (`forecast` messages).
- **A buy that times out is booked as failed.** If the network accepts a `buy` but the receipt times out, the game logs "trade failed" and doesn't count the stake. It hasn't happened (the one failed receipt on HCS was a real insufficient balance), but the fix would be to look the transaction up before deciding.
- **API responses aren't schema-checked.** Kalshi, Polymarket, FRED and mirror-node responses are parsed with type assertions, without schema validation. An agent's earlier note goes back into its prompt only after its hash matches HCS, and only as stripped, quoted data.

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
