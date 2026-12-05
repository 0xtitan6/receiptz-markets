import { randomBytes } from "node:crypto";
import { verifyMessage } from "ethers";
import { loadConfig, redactSecrets } from "../config.js";
import { sha256 } from "../hash.js";

export interface ChatMessage {
  role: "user";
  content: string;
}

export interface ChatResult {
  model: string;
  id: string;
  content: string;
  requestHash: string;
  responseHash: string;
  signature?: string;
  signatureKind?: string;
  signedText?: string;
  /** Address recovered from the ECDSA signature itself (EIP-191), not taken from the API's word. */
  signerAddress?: string;
}

interface AttestationReport {
  model_attestations?: Array<{
    signing_public_key?: string;
    signing_address?: string;
    signing_algo?: string;
  }>;
}

interface SignatureBody {
  text?: string;
  signature?: string;
  signature_kind?: string;
  signing_address?: string;
  error_code?: string;
  message?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function messageText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) return String(part.text ?? "");
        return "";
      })
      .join("");
  }
  return "";
}

async function modelSigningKey(model: string, apiKey: string, baseUrl: string): Promise<{
  publicKey: string;
  address: string;
}> {
  const url = new URL(`${baseUrl}/attestation/report`);
  url.searchParams.set("model", model);
  url.searchParams.set("provider", "near");
  url.searchParams.set("include_tls_fingerprint", "false");
  url.searchParams.set("signing_algo", "ecdsa");
  url.searchParams.set("nonce", randomBytes(32).toString("hex"));
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${apiKey}`,
      "x-no-aliasing": "true",
    },
    signal: AbortSignal.timeout(60_000),
  });
  const raw = await response.text();
  if (!response.ok) throw new Error(`${model}: attestation report ${response.status}`);
  const report = JSON.parse(raw) as AttestationReport;
  const match = (report.model_attestations ?? []).find(
    (item) => item.signing_algo === "ecdsa" && item.signing_public_key && item.signing_address,
  );
  if (!match?.signing_public_key || !match.signing_address) {
    throw new Error(`${model}: attestation report had no ECDSA model key`);
  }
  return { publicKey: match.signing_public_key, address: match.signing_address };
}

async function fetchSignature(
  id: string,
  apiKey: string,
  baseUrl: string,
  model: string,
): Promise<SignatureBody> {
  const url = `${baseUrl}/signature/${encodeURIComponent(id)}?signing_algo=ecdsa`;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(url, {
      headers: { Accept: "application/json", Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404) {
      await sleep(1000);
      continue;
    }
    const raw = await response.text();
    if (!response.ok) throw new Error(`${model}: signature ${response.status}`);
    const body = JSON.parse(raw) as SignatureBody;
    if (body.error_code || !body.signature || !body.text) {
      await sleep(1000);
      continue;
    }
    return body;
  }
  throw new Error(`${model}: no signature for ${id}`);
}

/**
 * Recover the signer of an EIP-191 (personal_sign) ECDSA signature over `text`.
 * Returns undefined if the signature does not parse.
 */
export function recoverSigner(text: string, signature: string): string | undefined {
  try {
    return verifyMessage(text, signature);
  } catch {
    return undefined;
  }
}

/**
 * The exact text a signature must cover. TEE (model-level) signatures sign
 * "model:requestHash:responseHash"; gateway signatures sign "requestHash:responseHash".
 * Both forms were observed live on Dec 5, 2026. No other format is accepted.
 */
export function expectedSignedTexts(model: string, requestHash: string, responseHash: string, attested: boolean): string[] {
  const tee = `${model}:${requestHash}:${responseHash}`;
  return attested ? [tee] : [tee, `${requestHash}:${responseHash}`];
}

/**
 * One non-streaming chat completion.
 * Jury calls are Incognito and keep the gateway signature.
 * Every call's ECDSA signature is verified locally: the signer is recovered from
 * the signed text and must match the signing address. The committer call also
 * pins the TEE model's published signing key, so the recovered signer must be
 * the attested key. Intel TDX quote verification is not performed.
 */
export async function completeChat(input: {
  model: string;
  messages: ChatMessage[];
  attested: boolean;
}): Promise<ChatResult> {
  const config = loadConfig();
  if (!config.nearAiApiKey) throw new Error("NEAR_AI_API_KEY is empty");
  const signing = input.attested
    ? await modelSigningKey(input.model, config.nearAiApiKey, config.nearAiBaseUrl)
    : undefined;

  const payload: Record<string, unknown> = {
    model: input.model,
    messages: input.messages,
    stream: false,
    // Reasoning models (gpt-5-nano) spend ~1,600 tokens before answering; 800 came back empty.
    max_tokens: 4000,
  };
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.nearAiApiKey}`,
    "Content-Type": "application/json",
    "x-no-aliasing": "true",
  };
  if (signing) headers["X-Model-Pub-Key"] = signing.publicKey;

  const send = async (body: Record<string, unknown>) => {
    const requestBody = JSON.stringify(body);
    const response = await fetch(`${config.nearAiBaseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: requestBody,
      signal: AbortSignal.timeout(120_000),
    });
    const responseBody = await response.text();
    return { response, requestBody, responseBody };
  };

  let sent = await send(payload);
  if (sent.response.status === 400 && "max_tokens" in payload) {
    sent = await send({
      model: payload.model,
      messages: payload.messages,
      stream: false,
    });
  }
  if (!sent.response.ok) {
    throw new Error(`${input.model}: chat ${sent.response.status} ${redactSecrets(sent.responseBody.slice(0, 180))}`);
  }

  const parsed = JSON.parse(sent.responseBody) as {
    id?: string;
    model?: string;
    choices?: Array<{ message?: unknown }>;
  };
  if (!parsed.id) throw new Error(`${input.model}: chat response had no id`);
  const content = messageText(parsed.choices?.[0]?.message);
  if (!content.trim()) throw new Error(`${input.model}: empty completion`);

  const signature = await fetchSignature(
    parsed.id,
    config.nearAiApiKey,
    config.nearAiBaseUrl,
    input.model,
  );
  const requestHash = sha256(sent.requestBody);
  const responseHash = sha256(sent.responseBody);
  // Exact match, the same contract verify-signatures checks against HCS later.
  if (!signature.text || !expectedSignedTexts(input.model, requestHash, responseHash, input.attested).includes(signature.text)) {
    throw new Error(
      `${input.model}: signature does not cover this request and response (${signature.signature_kind ?? "no kind"})`,
    );
  }
  // Verify the signature cryptographically: recover the signer from the signed text
  // and require it to be the address the API names (and, for TEE calls, the attested key).
  const recovered = recoverSigner(signature.text, signature.signature!);
  if (!recovered || recovered.toLowerCase() !== (signature.signing_address ?? "").toLowerCase()) {
    throw new Error(`${input.model}: signature does not verify against its signing address`);
  }
  if (signing && recovered.toLowerCase() !== signing.address.toLowerCase()) {
    throw new Error(`${input.model}: signature signer does not match the attestation key`);
  }

  return {
    // The model whose key was pinned and whose id is in the signed text, not an alias the gateway returns.
    model: input.model,
    id: parsed.id,
    content,
    requestHash,
    responseHash,
    signature: signature.signature,
    signatureKind: signature.signature_kind,
    signedText: signature.text,
    signerAddress: recovered,
  };
}
