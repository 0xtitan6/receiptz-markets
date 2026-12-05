import { createHash } from "node:crypto";
import { NotImplemented } from "../errors.js";
import type { Attestation, CommittedForecast, JuryResult, Prior, Resolution } from "../types.js";

export const COMMITTER_MODEL = "z-ai/glm-5.3-flash";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export interface CommitRequest {
  id: string;
  rule: Resolution;
  prior: Prior;
  jury: JuryResult;
}

/**
 * Final forecast, written by the attested TEE model.
 * Call with stream: false. Store the signature and the two hashes, not the text.
 */
export async function attestForecast(
  request: CommitRequest,
): Promise<{ probability: number; attestation: Attestation }> {
  void request;
  throw new NotImplemented("commit/committer");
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
