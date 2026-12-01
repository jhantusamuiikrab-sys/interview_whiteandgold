import { describe, it, expect } from "vitest";
import {
  scoreSlot,
  getSlot,
  rankSlots,
  slotLabel,
  forecastTurnedBad,
  type Hour,
} from "../lib/recommend";

// Helper to build one hour of weather. Defaults = a nice day.
function hour(time: string, overrides: Partial<Hour> = {}): Hour {
  return { time, temp: 18, rainChance: 0, rain: 0, wind: 8, code: 1, ...overrides };
}

// Two hours for a 10 AM slot on a given date.
function slot10(date: string, overrides: Partial<Hour> = {}): Hour[] {
  return [hour(`${date}T10:00`, overrides), hour(`${date}T11:00`, overrides)];
}

describe("scoreSlot", () => {
  it("rates a dry, mild, calm slot as great", () => {
    const r = scoreSlot(slot10("2026-12-02", { temp: 20 }));
    expect(r.rating).toBe("great");
    expect(r.score).toBeGreaterThanOrEqual(90);
  });

  it("explains in plain English", () => {
    const r = scoreSlot(slot10("2026-12-02", { temp: 12 }));
    expect(r.reason).toBe("Dry and 12°C, light wind");
  });

  it("rates heavy rain as poor", () => {
    const r = scoreSlot(slot10("2026-12-02", { rainChance: 90, rain: 3, code: 63 }));
    expect(r.rating).toBe("poor");
    expect(r.reason).toContain("Rain");
  });

  it("rates thunderstorms as poor", () => {
    const r = scoreSlot(slot10("2026-12-02", { rainChance: 80, rain: 4, code: 95 }));
    expect(r.rating).toBe("poor");
    expect(r.reason).toContain("Thunderstorms");
  });

  it("penalizes snow", () => {
    const snow = scoreSlot(slot10("2026-12-02", { temp: -2, rain: 1, code: 73 }));
    const dry = scoreSlot(slot10("2026-12-02", { temp: -2 }));
    expect(snow.score).toBeLessThan(dry.score);
    expect(snow.reason).toContain("Snow");
  });

  it("penalizes very cold weather and heat", () => {
    const mild = scoreSlot(slot10("2026-12-02", { temp: 20 }));
    expect(scoreSlot(slot10("2026-12-02", { temp: -15 })).score).toBeLessThan(mild.score);
    expect(scoreSlot(slot10("2026-12-02", { temp: 35 })).score).toBeLessThan(mild.score);
  });

  it("penalizes strong wind", () => {
    const calm = scoreSlot(slot10("2026-12-02", { wind: 5 }));
    const windy = scoreSlot(slot10("2026-12-02", { wind: 45 }));
    expect(windy.score).toBeLessThan(calm.score);
    expect(windy.reason).toContain("very windy");
  });

  it("never goes below 0 or above 100", () => {
    const worst = scoreSlot(slot10("2026-12-02", { temp: -30, rainChance: 100, rain: 10, wind: 90, code: 96 }));
    expect(worst.score).toBeGreaterThanOrEqual(0);
    expect(worst.score).toBeLessThanOrEqual(100);
  });
});

describe("getSlot", () => {
  it("returns null when the data for the slot is missing", () => {
    expect(getSlot([hour("2026-12-02T10:00")], "2026-12-02", 10)).toBeNull();
    expect(getSlot([], "2026-12-02", 10)).toBeNull();
  });
});

describe("rankSlots", () => {
  // Two days: tomorrow is rainy, the day after is nice.
  const hours: Hour[] = [];
  for (const h of [10, 11, 12, 13, 14, 15, 16, 17]) {
    const t = String(h).padStart(2, "0");
    hours.push(hour(`2026-12-02T${t}:00`, { rainChance: 90, rain: 2, code: 63 }));
    hours.push(hour(`2026-12-03T${t}:00`, { temp: 20 }));
  }

  it("sorts best to worst", () => {
    const ranked = rankSlots(hours, "2026-12-02", 0);
    expect(ranked.length).toBe(8);
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i - 1].score).toBeGreaterThanOrEqual(ranked[i].score);
    }
    expect(ranked[0].date).toBe("2026-12-03");
    expect(ranked[ranked.length - 1].date).toBe("2026-12-02");
  });

  it("skips slots that already ended today", () => {
    // It is 1 PM on Dec 2 -> the 10-12 slot is over, 12-2 is still running.
    const ranked = rankSlots(hours, "2026-12-02", 13);
    const todaySlots = ranked.filter((s) => s.date === "2026-12-02").map((s) => s.slotStart);
    expect(todaySlots).not.toContain(10);
    expect(todaySlots).toContain(12);
  });

  it("breaks ties by earlier date then earlier time", () => {
    const ranked = rankSlots(hours, "2026-12-02", 0).filter((s) => s.date === "2026-12-03");
    expect(ranked.map((s) => s.slotStart)).toEqual([10, 12, 14, 16]);
  });
});

describe("slotLabel", () => {
  it("formats slots for people", () => {
    expect(slotLabel(10)).toBe("10 AM–12 PM");
    expect(slotLabel(12)).toBe("12 PM–2 PM");
    expect(slotLabel(16)).toBe("4 PM–6 PM");
  });
});

describe("forecastTurnedBad", () => {
  const good = { score: 90, rating: "great" as const, reason: "" };
  const poor = { score: 30, rating: "poor" as const, reason: "" };
  const okish = { score: 65, rating: "ok" as const, reason: "" };

  it("flags a good booking that is now poor", () => {
    expect(forecastTurnedBad(90, poor)).toBe(true);
  });
  it("flags a big drop even if not poor", () => {
    expect(forecastTurnedBad(95, okish)).toBe(true);
  });
  it("does not flag if the forecast is the same or better", () => {
    expect(forecastTurnedBad(90, good)).toBe(false);
    expect(forecastTurnedBad(40, good)).toBe(false);
  });
  it("does not flag a booking that was already poor and stayed poor", () => {
    expect(forecastTurnedBad(30, poor)).toBe(false);
  });
  it("does not flag when there is no forecast", () => {
    expect(forecastTurnedBad(90, null)).toBe(false);
  });
});
