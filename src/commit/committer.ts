import { asProbability, parseJsonObject } from "../json.js";
import { completeChat } from "../near/client.js";
import type { Attestation, CommittedForecast, JuryResult, Prior, Resolution } from "../types.js";

export const COMMITTER_MODEL = "z-ai/glm-5.3-flash";

export interface CommitRequest {
  id: string;
  rule: Resolution;
  prior: Prior;
  jury: JuryResult;
}

/**
 * Final forecast, written by the attested TEE model with stream false.
 * The prompt tells the model to return the jury probability. The number in the
 * signed response is the one that gets logged, including when the model changes it.
 */
export async function attestForecast(
  request: CommitRequest,
): Promise<{ probability: number; attestation: Attestation }> {
  const content = [
    'Reply with JSON only: {"probability": <number between 0 and 1>}.',
    `Question: ${request.rule.question}`,
    `Resolution: ${request.rule.rawRule}`,
    `Release: ${request.rule.releaseAt}`,
    `Prior probability: ${request.prior.probability}`,
    `Jury probability: ${request.jury.probability}`,
    "Set probability to the jury probability.",
  ].join("\n");
  const chat = await completeChat({
    model: COMMITTER_MODEL,
    messages: [{ role: "user", content }],
    attested: true,
  });
  const probability = asProbability(parseJsonObject(chat.content).probability);
  return {
    probability,
    attestation: {
      modelId: chat.model,
      requestHash: chat.requestHash,
      responseHash: chat.responseHash,
      signature: chat.signature,
    },
  };
}

export async function commitForecast(request: CommitRequest): Promise<CommittedForecast> {
  const { probability, attestation } = await attestForecast(request);
  return {
    id: request.id,
    probability,
    prior: request.prior,
    jury: request.jury,
    attestation,
    committedAt: new Date().toISOString(),
  };
}
