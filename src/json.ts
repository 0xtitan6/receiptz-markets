export function parseJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed);
  const body = (fenced?.[1] ?? trimmed).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error(`Model did not return a JSON object: ${body.slice(0, 180)}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.slice(start, end + 1));
  } catch (error) {
    const message = error instanceof Error ? error.message : "invalid JSON";
    throw new Error(`Model returned JSON that did not parse (${message})`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Model JSON was not an object");
  }
  return parsed as Record<string, unknown>;
}

export function asProbability(value: unknown): number {
  const probability = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(probability) || probability <= 0 || probability >= 1) {
    throw new Error("probability must be a number in (0, 1)");
  }
  return probability;
}
