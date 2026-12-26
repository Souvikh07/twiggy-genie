export function shouldEnforceOpenHours(): boolean {
  return process.env.ENFORCE_OPEN_HOURS === "true";
}

function parseMinutesOfDay(hhmm: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Returns minutes since 00:00 in Asia/Kolkata (IST, UTC+05:30).
 */
export function getIstMinutesOfDay(now: Date = new Date()): number {
  const istMs = now.getTime() + 330 * 60 * 1000;
  const istDate = new Date(istMs);
  return istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
}

/**
 * Checks whether an "HH:MM-HH:MM" schedule (including overnight ranges like "18:00-02:00")
 * is open at the given timestamp in IST.
 */
export function isWithinOpenHoursIst(
  openHours: string,
  now: Date = new Date()
): boolean {
  const parts = openHours.split("-");
  if (parts.length !== 2) return true;
  const start = parseMinutesOfDay(parts[0]);
  const end = parseMinutesOfDay(parts[1]);
  if (start === null || end === null) return true;

  const current = getIstMinutesOfDay(now);
  if (start <= end) {
    return current >= start && current < end;
  }
  // Overnight range, e.g. 18:00-02:00
  return current >= start || current < end;
}

export function isRestaurantOpenNow(params: {
  isOpen: boolean;
  openHours: string;
  now?: Date;
  enforceOpenHours?: boolean;
}): { open: boolean; reason?: "IS_OPEN_FALSE" | "OUTSIDE_OPEN_HOURS" } {
  if (!params.isOpen) {
    return { open: false, reason: "IS_OPEN_FALSE" };
  }
  const enforce = params.enforceOpenHours ?? shouldEnforceOpenHours();
  if (enforce && !isWithinOpenHoursIst(params.openHours, params.now)) {
    return { open: false, reason: "OUTSIDE_OPEN_HOURS" };
  }
  return { open: true };
}
