import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Full reasoning for every agent forecast, published as games/<game>.json.
 * HCS stores only sha256(reasoning) on the bet or pass message (`seq`), so anyone
 * can check the text below was not edited after the fact: npm run verify-reasoning.
 */
export interface ReasoningEntry {
  /** HCS sequence number of the bet or pass message that carries reasoningHash. */
  seq: number;
  round: number;
  agent: string;
  accountId: string;
  model: string;
  probability: number;
  action: "trade" | "pass";
  side?: "yes" | "no";
  stakeHbar?: number;
  /** Set when a committed bet did not fill, e.g. "trade failed: ...". */
  note?: string;
  reasoning: string;
  reasoningHash: string;
}

export interface GameRecord {
  game: string;
  season: number;
  topicId: string;
  /** Contract id and market id, "0.0.x#n". */
  market: string;
  forecastId: string;
  question: string;
  startedAt: string;
  /** What each agent was told about its own past (built from HCS and earlier game files). */
  memory: Record<string, string[]>;
  entries: ReasoningEntry[];
}

export const GAMES_DIR = join(process.cwd(), "games");

export function writeGameRecord(record: GameRecord): string {
  if (!existsSync(GAMES_DIR)) mkdirSync(GAMES_DIR, { recursive: true });
  const path = join(GAMES_DIR, `${record.game}.json`);
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
  return path;
}

export function readGameRecords(): GameRecord[] {
  if (!existsSync(GAMES_DIR)) return [];
  return readdirSync(GAMES_DIR)
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(join(GAMES_DIR, name), "utf8")) as GameRecord)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}
