export interface Config {
  hederaAccountId: string;
  hederaPrivateKey: string;
  hcsTopicId: string;
  nearAiApiKey: string;
  blsApiKey: string;
  /** Current NEAR AI Cloud base. api.near.ai is retired. */
  nearAiBaseUrl: string;
  /** Attested model that writes the forecast HCS commits. Non-streaming only. */
  committerModel: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    hederaAccountId: env.HEDERA_ACCOUNT_ID ?? "",
    hederaPrivateKey: env.HEDERA_PRIVATE_KEY ?? "",
    hcsTopicId: env.HCS_TOPIC_ID ?? "",
    nearAiApiKey: env.NEAR_AI_API_KEY ?? "",
    blsApiKey: env.BLS_API_KEY ?? "",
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
  ];
  return required.filter(([key]) => config[key] === "").map(([, name]) => name);
}
