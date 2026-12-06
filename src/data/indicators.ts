import type { LeadingIndicators, Resolution } from "../types.js";

const NOWCAST_URL =
  "https://www.clevelandfed.org/-/media/files/webcharts/inflationnowcasting/nowcast_month.json";

interface NowcastPoint {
  value?: string;
}

interface NowcastChart {
  chart?: { subcaption?: string };
  dataset?: Array<{ seriesname?: string; data?: NowcastPoint[] }>;
}

function sameMonth(subcaption: string, referenceMonth: string): boolean {
  const chart = /^(\d{4})-(\d{1,2})$/.exec(subcaption);
  const target = /^(\d{4})-(\d{2})$/.exec(referenceMonth);
  if (!chart || !target) return false;
  return Number(chart[1]) === Number(target[1]) && Number(chart[2]) === Number(target[2]);
}

/** Latest Cleveland Fed nowcast value for one series ("CPI Inflation", "Core CPI Inflation", ...) and month. */
export async function fetchClevelandNowcast(referenceMonth: string, seriesName: string): Promise<number> {
  const response = await fetch(NOWCAST_URL, {
    headers: { "User-Agent": "receiptz-markets/0.1" },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`Cleveland Fed nowcast ${response.status}`);
  const charts = (await response.json()) as NowcastChart[];
  const chart = charts.find((item) => sameMonth(item.chart?.subcaption ?? "", referenceMonth));
  if (!chart) throw new Error(`Cleveland Fed nowcast has no chart for ${referenceMonth}`);
  const points = chart.dataset?.find((item) => item.seriesname === seriesName)?.data ?? [];
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const raw = points[i]?.value;
    const value = Number(raw);
    if (raw !== undefined && raw !== "" && Number.isFinite(value)) return value;
  }
  throw new Error(`Cleveland Fed nowcast has no ${seriesName} value for ${referenceMonth}`);
}

/**
 * Cleveland Fed month-over-month CPI nowcast for the contract's reference month.
 * Labor releases would use weekly claims instead. This run is CPI, so claims are omitted.
 * The nowcast is context for the jury. It is not blended into the statistical prior.
 */
export async function fetchLeadingIndicators(rule: Resolution): Promise<LeadingIndicators> {
  if (rule.series !== "cpi") return {};
  const response = await fetch(NOWCAST_URL, {
    headers: { "User-Agent": "receiptz-markets/0.1" },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`Cleveland Fed nowcast ${response.status}`);
  const charts = (await response.json()) as NowcastChart[];
  const chart = charts.find((item) => sameMonth(item.chart?.subcaption ?? "", rule.referenceMonth));
  if (!chart) throw new Error(`Cleveland Fed nowcast has no chart for ${rule.referenceMonth}`);
  const series = chart.dataset?.find((item) => item.seriesname === "CPI Inflation");
  const points = series?.data ?? [];
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const value = Number(points[i]?.value);
    if (Number.isFinite(value)) return { cpiNowcast: value };
  }
  throw new Error(`Cleveland Fed nowcast has no CPI value for ${rule.referenceMonth}`);
}
