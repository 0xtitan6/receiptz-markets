import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface Config {
  hederaAccountId: string;
  hederaPrivateKey: string;
  hcsTopicId: string;
  nearAiApiKey: string;
  blsApiKey: string;
  /** Hedera contract id (0.0.x) of the deployed ParimutuelMarket. Written by npm run deploy-market. */
  marketContractId: string;
  /** Market id inside that contract. Written by npm run deploy-market. */
  marketId: string;
  /** Current NEAR AI Cloud base. api.near.ai is retired. */
  nearAiBaseUrl: string;
  /** Attested model that writes the forecast HCS commits. Non-streaming only. */
  committerModel: string;
}

export function projectRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..");
}

export function envPath(): string {
  return resolve(projectRoot(), ".env");
}

let envLoaded = false;

/** Load the repo-root .env. Does not override variables already set in the process. */
export function loadEnvFile(): void {
  if (envLoaded) return;
  envLoaded = true;
  const path = envPath();
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith("'") && value.endsWith("'")) ||
      (value.startsWith('"') && value.endsWith('"'))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function readEnv(env: NodeJS.ProcessEnv, name: string): string {
  return (env[name] ?? "").trim();
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  loadEnvFile();
  return {
    hederaAccountId: readEnv(env, "HEDERA_ACCOUNT_ID"),
    hederaPrivateKey: readEnv(env, "HEDERA_PRIVATE_KEY"),
    hcsTopicId: readEnv(env, "HCS_TOPIC_ID"),
    nearAiApiKey: readEnv(env, "NEAR_AI_API_KEY"),
    blsApiKey: readEnv(env, "BLS_API_KEY"),
    marketContractId: readEnv(env, "MARKET_CONTRACT_ID"),
    marketId: readEnv(env, "MARKET_ID"),
    nearAiBaseUrl: "https://cloud-api.near.ai/v1",
    committerModel: "z-ai/glm-5.3-flash",
  };
}

export function missingConfig(config: Config): string[] {
  const required: Array<[keyof Config, string]> = [
    ["hederaAccountId", "HEDERA_ACCOUNT_ID"],
    ["hederaPrivateKey", "HEDERA_PRIVATE_KEY"],
    ["hcsTopicId", "HCS_TOPIC_ID"],
    ["nearAiApiKey", "NEAR_AI_API_KEY"],
    ["blsApiKey", "BLS_API_KEY"],
    ["marketContractId", "MARKET_CONTRACT_ID"],
    ["marketId", "MARKET_ID"],
  ];
  return required.filter(([key]) => config[key] === "").map(([, name]) => name);
}

export function redact(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join("[redacted]");
}

/** Every secret currently in the environment: API keys and all private keys (operator, agents, past seasons). */
function secretValues(): string[] {
  const values = Object.entries(process.env)
    .filter(([name, value]) => value && value.length >= 8 && /(_KEY|_PRIVATE_KEY|API_KEY|TOKEN|SECRET)$/.test(name))
    .map(([, value]) => value!.trim());
  // Hex keys can surface with or without a 0x prefix, so redact both forms.
  const variants = values.flatMap((value) =>
    /^0x[0-9a-f]+$/i.test(value) ? [value, value.slice(2)] : /^[0-9a-f]{32,}$/i.test(value) ? [value, `0x${value}`] : [value],
  );
  // Longest first, so a key is never partly redacted by a shorter one it contains.
  return [...new Set(variants)].sort((a, b) => b.length - a.length);
}

/** Remove every known secret from text before it is printed or thrown. */
export function redactSecrets(text: string): string {
  return secretValues().reduce((out, secret) => redact(out, secret), text);
}

/** Message for a top-level error, with secrets removed. */
export function errorText(error: unknown): string {
  return redactSecrets(error instanceof Error ? error.message : String(error));
}

/** Set NAME=value in the repo-root .env, creating the line or the file if needed. The file is kept owner-only (0600). */
export function writeEnvValue(name: string, value: string): void {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) throw new Error(`Invalid .env variable name: ${name}`);
  if (/[\r\n]/.test(value)) throw new Error(`Value for ${name} must be one line`);
  const path = envPath();
  const current = existsSync(path) ? readFileSync(path, "utf8") : "";
  const pattern = new RegExp(`^${name}=.*$`, "m");
  const next = pattern.test(current)
    ? current.replace(pattern, () => `${name}=${value}`)
    : `${current.trimEnd()}${current.trim() ? "\n" : ""}${name}=${value}\n`;
  writeFileSync(path, next.endsWith("\n") ? next : `${next}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
  process.env[name] = value;
}
