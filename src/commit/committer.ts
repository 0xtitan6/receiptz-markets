import { asProbability, parseJsonObject } from "../json.js";
import { completeChat } from "../near/client.js";
import type { Attestation, CommittedForecast, JuryResult, Prior, Resolution } from "../types.js";

export const COMMITTER_MODEL = "z-ai/glm-5.3-flash";

/** The committer is told to copy the jury number. A bigger gap than this fails the run. */
export const MAX_COMMITTER_DRIFT = 0.01;

export interface CommitRequest {
  id: string;
  rule: Resolution;
  prior: Prior;
  jury: JuryResult;
}

/**
 * Final forecast, written by the attested TEE model with stream false.
 * The prompt tells the model to return the jury probability. The number in the
 * signed response is the one that gets logged. If it differs from the jury by more than
 * MAX_COMMITTER_DRIFT, the run fails before anything is written to HCS.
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
  const drift = Math.abs(probability - request.jury.probability);
  if (drift > MAX_COMMITTER_DRIFT) {
    throw new Error(
      `Committer returned ${probability.toFixed(4)} but the jury said ${request.jury.probability.toFixed(4)} (gap ${drift.toFixed(4)} > ${MAX_COMMITTER_DRIFT})`,
    );
  }
  return {
    probability,
    attestation: {
      modelId: chat.model,
      requestHash: chat.requestHash,
      responseHash: chat.responseHash,
      signature: chat.signature,
      signer: chat.signerAddress,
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
