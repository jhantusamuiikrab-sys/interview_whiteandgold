import { pool } from "./db";
import { CITIES } from "./cities";
import { TIMEZONE } from "./time";
import type { Hour } from "./recommend";

// How long a cached forecast is considered fresh.
// Forecasts only change a little within an hour, so we call Open-Meteo at most
// once per hour per city (6 cities = at most 144 calls a day).
const CACHE_MINUTES = 60;

export type WeatherResult = {
  hours: Hour[];
  fetchedAt: string; // ISO time of when the data was fetched from Open-Meteo
  stale: boolean; // true if Open-Meteo failed and we are showing older cached data
};

// Ask Open-Meteo for the next 7 days, hourly, in Toronto time.
async function fetchFromOpenMeteo(city: string): Promise<Hour[]> {
  const { lat, lon } = CITIES[city];
  const url =
    "https://api.open-meteo.com/v1/forecast" +
    `?latitude=${lat}&longitude=${lon}` +
    "&hourly=temperature_2m,precipitation_probability,precipitation,wind_speed_10m,weather_code" +
    `&timezone=${encodeURIComponent(TIMEZONE)}` +
    "&wind_speed_unit=kmh&forecast_days=7";

  // Give up after 8 seconds so the page doesn't hang forever.
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (!res.ok) throw new Error(`Open-Meteo returned ${res.status}`);

  const json = await res.json();
  const h = json.hourly;
  if (!h || !Array.isArray(h.time)) throw new Error("Open-Meteo sent unexpected data");

  // Turn Open-Meteo's "parallel arrays" into a simple list of hours.
  // Some values can be null, so we default them to 0 to avoid NaN.
  return h.time.map((time: string, i: number) => ({
    time, // already Toronto local time, e.g. "2026-12-01T10:00"
    temp: h.temperature_2m[i] ?? 0,
    rainChance: h.precipitation_probability?.[i] ?? 0,
    rain: h.precipitation[i] ?? 0,
    wind: h.wind_speed_10m[i] ?? 0,
    code: h.weather_code[i] ?? 0,
  }));
}

// Main function: look in Supabase first, call Open-Meteo only if the cache is old.
export async function getWeather(city: string): Promise<WeatherResult> {
  if (!CITIES[city]) throw new Error("Unknown city");

  // 1) Look in the cache.
  let cached: { hours: Hour[]; fetchedAt: Date } | null = null;
  try {
    const { rows } = await pool.query(
      "select data, fetched_at from weather_cache where city = $1",
      [city]
    );
    if (rows[0]) cached = { hours: rows[0].data, fetchedAt: new Date(rows[0].fetched_at) };
  } catch (err) {
    console.error("Cache read failed", err); // keep going, we can still call Open-Meteo
  }

  // 2) Fresh enough? Use it.
  if (cached) {
    const ageMinutes = (Date.now() - cached.fetchedAt.getTime()) / 60000;
    if (ageMinutes < CACHE_MINUTES) {
      return { hours: cached.hours, fetchedAt: cached.fetchedAt.toISOString(), stale: false };
    }
  }

  // 3) Old or missing: call Open-Meteo and save the result.
  try {
    const hours = await fetchFromOpenMeteo(city);
    const now = new Date();
    try {
      await pool.query(
        `insert into weather_cache (city, data, fetched_at) values ($1, $2, $3)
         on conflict (city) do update set data = excluded.data, fetched_at = excluded.fetched_at`,
        [city, JSON.stringify(hours), now]
      );
    } catch (err) {
      console.error("Cache write failed", err); // not fatal
    }
    return { hours, fetchedAt: now.toISOString(), stale: false };
  } catch (err) {
    console.error("Open-Meteo failed", err);
    // 4) Open-Meteo is down: show the old cached data (marked stale) rather than nothing.
    if (cached) {
      return { hours: cached.hours, fetchedAt: cached.fetchedAt.toISOString(), stale: true };
    }
    throw err; // nothing to show at all
  }
}
