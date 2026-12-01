// ------------------------------------------------------------
// Recommendation logic. Pure functions only (no network, no DB),
// so it is easy to test and easy to explain.
// ------------------------------------------------------------

// One hour of forecast. "time" is Toronto local time like "2026-12-01T10:00".
export type Hour = {
  time: string;
  temp: number; // °C
  rainChance: number; // 0-100 (%)
  rain: number; // mm in that hour (rain + snow water equivalent)
  wind: number; // km/h
  code: number; // WMO weather code (snow, thunderstorm, fog...)
};

export type Rating = "great" | "ok" | "poor";

export type SlotResult = {
  score: number; // 0-100, higher is better
  rating: Rating;
  reason: string; // short plain-English reason
};

export type RankedSlot = SlotResult & {
  date: string; // "2026-12-01"
  slotStart: number; // 10, 12, 14 or 16
  label: string; // "10 AM–12 PM"
};

// Daytime slots, each 2 hours long: 10-12, 12-2, 2-4, 4-6.
export const SLOT_STARTS = [10, 12, 14, 16];
export const SLOT_LENGTH = 2;

export function hourLabel(h: number): string {
  if (h === 0 || h === 24) return "12 AM";
  if (h === 12) return "12 PM";
  return h > 12 ? `${h - 12} PM` : `${h} AM`;
}

export function slotLabel(start: number): string {
  return `${hourLabel(start)}–${hourLabel(start + SLOT_LENGTH)}`;
}

// WMO weather codes grouped into simple types.
const isThunder = (c: number) => c >= 95 && c <= 99;
const isFreezingRain = (c: number) => c === 66 || c === 67 || c === 56 || c === 57;
const isSnow = (c: number) => (c >= 71 && c <= 77) || c === 85 || c === 86;
const isFog = (c: number) => c === 45 || c === 48;

const average = (nums: number[]) => nums.reduce((a, b) => a + b, 0) / nums.length;

// Score one slot (the hours inside it) from 0 to 100.
// We start at 100 and subtract points for things that hurt a showing.
export function scoreSlot(hours: Hour[]): SlotResult {
  const temp = average(hours.map((h) => h.temp));
  const wind = Math.max(...hours.map((h) => h.wind));
  const rainChance = Math.max(...hours.map((h) => h.rainChance));
  const rainMm = hours.reduce((sum, h) => sum + h.rain, 0);
  const codes = hours.map((h) => h.code);

  let score = 100;

  // 1) Rain / snow matters most: wet shoes, muddy floors, bad photos, fewer visitors.
  score -= rainChance * 0.4; // 100% chance = -40
  if (rainMm >= 2) score -= 30;
  else if (rainMm >= 0.2) score -= 15;

  // Special bad weather
  const thunder = codes.some(isThunder);
  const freezing = codes.some(isFreezingRain);
  const snow = codes.some(isSnow);
  const fog = codes.some(isFog);
  if (thunder) score -= 40;
  if (freezing) score -= 35;
  if (snow) score -= 25;
  if (fog) score -= 10; // bad for exterior photos

  // 2) Temperature: comfortable is about 15-25°C. Cold is penalized per degree below 15,
  //    heat per degree above 25 (heat is a bit worse because of staying inside hot homes).
  if (temp < 15) score -= Math.min(25, (15 - temp) * 1.2);
  if (temp > 25) score -= Math.min(25, (temp - 25) * 2);

  // 3) Wind: above 20 km/h is annoying (doors, signs, hair), above 40 km/h is bad.
  if (wind > 20) score -= Math.min(20, (wind - 20) * 0.8);

  score = Math.max(0, Math.min(100, Math.round(score)));

  // ---- Plain-English reason, e.g. "Dry and 12°C, light wind" ----
  let wet = "Dry";
  if (thunder) wet = "Thunderstorms";
  else if (freezing) wet = "Freezing rain";
  else if (snow) wet = "Snow";
  else if (rainMm >= 0.2) wet = "Rain expected";
  else if (rainChance >= 40) wet = `${Math.round(rainChance)}% chance of rain`;
  else if (fog) wet = "Foggy";

  let windText = "light wind";
  if (wind >= 40) windText = "very windy";
  else if (wind >= 20) windText = "breezy";

  const reason = `${wet} and ${Math.round(temp)}°C, ${windText}`;
  const rating: Rating = score >= 75 ? "great" : score >= 55 ? "ok" : "poor";

  return { score, rating, reason };
}

// Find the hours for one slot on one date and score them. Returns null if we don't have the data.
export function getSlot(hours: Hour[], date: string, slotStart: number): SlotResult | null {
  const wanted = hours.filter((h) => {
    const hour = parseInt(h.time.slice(11, 13), 10);
    return h.time.startsWith(date) && hour >= slotStart && hour < slotStart + SLOT_LENGTH;
  });
  if (wanted.length < SLOT_LENGTH) return null;
  return scoreSlot(wanted);
}

// Rank every upcoming slot in the forecast from best to worst.
// "today" and "nowHour" are Toronto time; slots that already ended are skipped.
export function rankSlots(hours: Hour[], today: string, nowHour: number): RankedSlot[] {
  const dates = Array.from(new Set(hours.map((h) => h.time.slice(0, 10))));
  const result: RankedSlot[] = [];

  for (const date of dates) {
    for (const start of SLOT_STARTS) {
      if (date < today) continue;
      if (date === today && start + SLOT_LENGTH <= nowHour) continue; // already over
      const slot = getSlot(hours, date, start);
      if (slot) result.push({ ...slot, date, slotStart: start, label: slotLabel(start) });
    }
  }

  // Best first. On a tie, the earlier date wins, then the earlier time.
  result.sort(
    (a, b) =>
      b.score - a.score || a.date.localeCompare(b.date) || a.slotStart - b.slotStart
  );
  return result;
}

// Small summary for each day in the week view (daytime hours 8 AM - 6 PM).
export type DaySummary = { date: string; high: number; low: number; maxRainChance: number; totalRain: number };

export function summarizeDays(hours: Hour[]): DaySummary[] {
  const dates = Array.from(new Set(hours.map((h) => h.time.slice(0, 10))));
  const days: DaySummary[] = [];
  for (const date of dates) {
    const day = hours.filter((h) => {
      const hour = parseInt(h.time.slice(11, 13), 10);
      return h.time.startsWith(date) && hour >= 8 && hour < 18;
    });
    if (day.length === 0) continue;
    days.push({
      date,
      high: Math.round(Math.max(...day.map((h) => h.temp))),
      low: Math.round(Math.min(...day.map((h) => h.temp))),
      maxRainChance: Math.round(Math.max(...day.map((h) => h.rainChance))),
      totalRain: Math.round(day.reduce((s, h) => s + h.rain, 0) * 10) / 10,
    });
  }
  return days;
}

// Should we warn the agent that a booked showing now looks worse?
// Flag it if the forecast is now "poor" (and wasn't before), or the score dropped by 20+ points.
export function forecastTurnedBad(bookedScore: number | null, current: SlotResult | null): boolean {
  if (!current) return false;
  if (bookedScore === null) return current.rating === "poor";
  const wasPoor = bookedScore < 55;
  if (current.rating === "poor" && !wasPoor) return true;
  return bookedScore - current.score >= 20;
}
