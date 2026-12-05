import { loadConfig, redact } from "../config.js";
import type { Observation, Resolution } from "../types.js";

interface BlsPoint {
  year: string;
  period: string;
  value: string;
}

interface BlsResponse {
  status?: string;
  message?: string[];
  Results?: { series?: Array<{ data?: BlsPoint[] }> };
}

export function periodIndex(period: string): number {
  const match = /^(\d{4})-(\d{2})/.exec(period);
  if (!match) throw new Error(`Bad period ${period}`);
  return Number(match[1]) * 12 + Number(match[2]) - 1;
}

/**
 * March–December 2020 are left out of base rates.
 * `period` is YYYY-MM or YYYY-MM-DD.
 */
export function isExcludedPandemicPeriod(period: string): boolean {
  const month = period.slice(0, 7);
  return month >= "2020-03" && month <= "2020-12";
}

export function usableHistory(observations: Observation[]): Observation[] {
  return observations.filter((obs) => !isExcludedPandemicPeriod(obs.period));
}

/** Round half away from negative infinity, to one decimal. Matches a one-decimal print. */
/** Round to one decimal, halves away from zero like published BLS figures (−0.15 → −0.2, not −0.1). */
export function roundTenth(value: number): number {
  return (Math.sign(value) * Math.round(Math.abs(value) * 10)) / 10;
}

function blsPeriod(point: BlsPoint): string | undefined {
  const month = /^M(\d{2})$/.exec(point.period);
  if (!month) return undefined;
  return `${point.year}-${month[1]}`;
}

/**
 * Seasonally adjusted CPI-U, turned into one-decimal month-over-month percent changes.
 * The API's own percent-change field needs a registration flag that is easy to miss,
 * so the change is computed from the index.
 *
 * Revised history is what BLS serves today. The base rate is not a vintage of first prints.
 */
export async function fetchHistory(rule: Resolution): Promise<Observation[]> {
  if (rule.series !== "cpi" || rule.blsSeriesId !== "CUSR0000SA0") {
    throw new Error(`History is only wired for CUSR0000SA0, got ${rule.series} ${rule.blsSeriesId}`);
  }
  const apiKey = loadConfig().blsApiKey;
  if (!apiKey) throw new Error("BLS_API_KEY is empty");

  const endYear = new Date().getUTCFullYear();
  const requestBody = JSON.stringify({
    seriesid: [rule.blsSeriesId],
    startyear: String(endYear - 11),
    endyear: String(endYear),
    registrationkey: apiKey,
  });
  const response = await fetch("https://api.bls.gov/publicAPI/v2/timeseries/data/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: requestBody,
    signal: AbortSignal.timeout(30_000),
  });
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`BLS ${response.status}: ${redact(raw.slice(0, 240), apiKey)}`);
  }
  const payload = JSON.parse(raw) as BlsResponse;
  if (payload.status !== "REQUEST_SUCCEEDED") {
    const message = (payload.message ?? []).join("; ");
    throw new Error(`BLS ${payload.status ?? "error"}: ${redact(message, apiKey)}`);
  }
  const data = payload.Results?.series?.[0]?.data ?? [];
  const levels = data
    .map((point) => {
      const period = blsPeriod(point);
      const value = Number(point.value);
      if (!period || !Number.isFinite(value)) return undefined;
      return { period, value };
    })
    .filter((point): point is { period: string; value: number } => point !== undefined)
    .sort((a, b) => periodIndex(a.period) - periodIndex(b.period));

  const changes: Observation[] = [];
  for (let i = 1; i < levels.length; i += 1) {
    const previous = levels[i - 1];
    const current = levels[i];
    if (!previous || !current) continue;
    if (periodIndex(current.period) - periodIndex(previous.period) !== 1) continue;
    if (previous.value === 0) continue;
    const monthOverMonth = (current.value / previous.value - 1) * 100;
    changes.push({ period: current.period, value: roundTenth(monthOverMonth) });
  }
  if (changes.length === 0) throw new Error("BLS returned no month-over-month changes");
  return changes;
}
