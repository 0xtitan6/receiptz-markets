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

export function agentEnvNames(index: number): { id: string; key: string } {
  return { id: `AGENT_${index}_ID`, key: `AGENT_${index}_KEY` };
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
