/** New trades only inside this window. Times are before the release. */
export const TRADE_WINDOW = {
  openHoursBefore: 48,
  closeHoursBefore: 2,
  hardStopMinutesBefore: 30,
} as const;

export type WindowStatus = "too_early" | "open" | "too_late" | "hard_stop" | "released";

export function windowStatus(now: Date, releaseAt: Date): WindowStatus {
  const minutes = (releaseAt.getTime() - now.getTime()) / 60_000;
  if (minutes <= 0) return "released";
  if (minutes <= TRADE_WINDOW.hardStopMinutesBefore) return "hard_stop";
  if (minutes < TRADE_WINDOW.closeHoursBefore * 60) return "too_late";
  if (minutes <= TRADE_WINDOW.openHoursBefore * 60) return "open";
  return "too_early";
}

/** No new orders once the window closes, and never after the number is out. */
export function canOpenTrade(now: Date, releaseAt: Date): boolean {
  return windowStatus(now, releaseAt) === "open";
}
