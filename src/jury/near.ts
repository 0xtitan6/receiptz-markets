/**
 * NEAR AI Cloud client.
 *
 * Endpoint: https://cloud-api.near.ai/v1
 * Jury calls use the Incognito tier (gateway-level signatures).
 * The committed forecast is a separate call, in commit/committer.ts:
 * z-ai/glm-5.3-flash inside a TEE, with stream: false.
 * In testing, only non-streamed GLM calls received a model-level signature.
 *
 * Signed payload: model_id : sha256(request) : sha256(response)
 * Those hashes are what HCS stores.
 */

export { JURY_LABS, collectVotes } from "./jury.js";
