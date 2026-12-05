import { loadConfig } from "../config.js";

/**
 * The four competing agents. Each one is a different lab's model with a different
 * lens on the same data, its own Hedera testnet account, and its own bankroll.
 * Different lenses are the point: agents that see the question the same way
 * would all buy the same side and never trade against each other.
 */
export interface AgentSpec {
  index: number;
  name: string;
  model: string;
  lens: string;
}

export const GAME_AGENTS: AgentSpec[] = [
  {
    index: 1,
    name: "Tape",
    model: "anthropic/claude-haiku-5-5",
    lens: "You trust where traders put money. Anchor on the OUTSIDE MARKETS prices and move away from them only for strong reasons.",
  },
  {
    index: 2,
    name: "Ledger",
    model: "openai/gpt-5-nano",
    lens: "You trust history and hard data. Anchor on the HISTORY section and treat market prices as noisy.",
  },
  {
    index: 3,
    name: "Nowcast",
    model: "google/gemini-2.5-flash-lite",
    lens: "You trust the FORWARD-LOOKING section most: nowcasts and what markets expect for the step before this one. Ask how far they point from the resolution threshold.",
  },
  {
    index: 4,
    name: "Contrarian",
    // grok-4.7 timed out twice on Dec 5; grok-4.6 answered in about 13 s.
    model: "x-ai/grok-4.6",
    lens: "You look for crowded trades. When the pool price runs far from the outside markets, ask whether the other agents have overreacted.",
  },
];

export interface AgentAccount extends AgentSpec {
  accountId: string;
  privateKey: string;
}

/**
 * .env names for an agent. The current season uses AGENT_n_*; a finished season's
 * accounts are kept as S<season>_AGENT_n_* so their positions can still be redeemed.
 */
export function agentEnvNames(index: number, season?: number): { id: string; key: string } {
  const prefix = season === undefined ? "" : `S${season}_`;
  return { id: `${prefix}AGENT_${index}_ID`, key: `${prefix}AGENT_${index}_KEY` };
}

/** Current season number (GAME_SEASON in .env), 1 if unset. */
export function currentSeason(): number {
  loadConfig();
  const season = Number((process.env.GAME_SEASON ?? "1").trim() || "1");
  if (!Number.isInteger(season) || season < 1) throw new Error("GAME_SEASON must be a positive integer");
  return season;
}

/** Every agent account from earlier seasons still in .env, for redeeming old positions. */
export function loadPastSeasonAccounts(): Array<AgentAccount & { season: number }> {
  const current = currentSeason();
  const accounts: Array<AgentAccount & { season: number }> = [];
  for (let season = 1; season < current; season += 1) {
    for (const spec of GAME_AGENTS) {
      const names = agentEnvNames(spec.index, season);
      const accountId = (process.env[names.id] ?? "").trim();
      const privateKey = (process.env[names.key] ?? "").trim();
      if (accountId && privateKey) accounts.push({ ...spec, accountId, privateKey, season });
    }
  }
  return accounts;
}

/** Accounts written by npm run create-agents. Throws if any is missing. */
export function loadAgentAccounts(): AgentAccount[] {
  loadConfig();
  return GAME_AGENTS.map((spec) => {
    const names = agentEnvNames(spec.index);
    const accountId = (process.env[names.id] ?? "").trim();
    const privateKey = (process.env[names.key] ?? "").trim();
    if (!accountId || !privateKey) {
      throw new Error(`${names.id} / ${names.key} are empty. Run npm run create-agents first.`);
    }
    return { ...spec, accountId, privateKey };
  });
}
