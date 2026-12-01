"use client";

import { useEffect, useState } from "react";
import { CITY_NAMES } from "../lib/cities";
import {
  SLOT_STARTS,
  slotLabel,
  rankSlots,
  summarizeDays,
  type Hour,
  type Rating,
  type SlotResult,
} from "../lib/recommend";

// ---------- 1) Types ----------
type WeatherData = { hours: Hour[]; fetchedAt: string; stale: boolean };

type Showing = {
  id: string;
  address: string;
  agentName: string;
  city: string;
  date: string;
  slotStart: number;
  slotLabel: string;
  current: SlotResult | null;
  forecastFailed: boolean;
  flagged: boolean;
};

// ---------- Small helpers ----------
function prettyDate(date: string): string {
  return new Date(date + "T12:00:00").toLocaleDateString("en-CA", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function ratingText(r: Rating): string {
  if (r === "great") return "Great";
  if (r === "ok") return "OK";
  return "Poor";
}

function torontoNowInBrowser() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: parseInt(get("hour"), 10) };
}

export default function Home() {
  // ---------- 2) State ----------
  const [city, setCity] = useState("Toronto");

  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [weatherError, setWeatherError] = useState("");

  const [showings, setShowings] = useState<Showing[]>([]);
  const [showingsLoading, setShowingsLoading] = useState(true);
  const [showingsError, setShowingsError] = useState("");

  // Form fields
  const [address, setAddress] = useState("");
  const [agentName, setAgentName] = useState("");
  const [date, setDate] = useState("");
  const [slotStart, setSlotStart] = useState(SLOT_STARTS[0]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");

  // ---------- 3) Data loading ----------
  async function loadWeather(cityName: string) {
    setWeatherLoading(true);
    setWeatherError("");
    try {
      const res = await fetch(`/api/weather?city=${encodeURIComponent(cityName)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      setWeather(data);
    } catch (err) {
      setWeather(null);
      setWeatherError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't load the forecast. Check your connection and try again."
      );
    } finally {
      setWeatherLoading(false);
    }
  }

  async function loadShowings() {
    setShowingsLoading(true);
    setShowingsError("");
    try {
      const res = await fetch("/api/showings");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      setShowings(data.showings);
    } catch (err) {
      setShowingsError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't load saved showings. Check your connection and try again."
      );
    } finally {
      setShowingsLoading(false);
    }
  }

  useEffect(() => {
    loadWeather(city);
  }, [city]);

  useEffect(() => {
    loadShowings();
  }, []);

  // ---------- 4) Actions ----------
  async function saveShowing() {
    setFormError("");
    setFormSuccess("");

    if (address.trim().length < 3) return setFormError("Please enter the property address.");
    if (agentName.trim().length < 2) return setFormError("Please enter the agent's name.");
    if (!date) return setFormError("Please choose a date.");

    setSaving(true);
    try {
      const res = await fetch("/api/showings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address, agentName, city, date, slotStart }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save.");
      setFormSuccess("Showing saved to your schedule.");
      setAddress("");
      await loadShowings();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteShowing(id: string) {
    if (!confirm("Remove this showing?")) return;
    try {
      const res = await fetch(`/api/showings?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      await loadShowings();
    } catch {
      alert("We couldn't remove the showing. Please try again.");
    }
  }

  // ---------- Work out what to show from the weather ----------
  const now = torontoNowInBrowser();
  const ranked = weather ? rankSlots(weather.hours, now.date, now.hour) : [];
  const days = weather ? summarizeDays(weather.hours) : [];
  const top3 = ranked.slice(0, 3);
  const bestForDay = (d: string) => ranked.find((s) => s.date === d);
  const flaggedCount = showings.filter((s) => s.flagged).length;

  // ---------- 5) The screen ----------
  return (
    <main className="container">
      {/* ----- Header & City Selector ----- */}
      <header className="app-header">
        <div>
          <span className="eyebrow">Real Estate Weather Intelligence</span>
          <h1>Showing Day Planner</h1>
          <p className="sub">Schedule open houses during peak weather windows. All times in Toronto time.</p>
        </div>

        <div className="city-picker">
          <label htmlFor="city">Target Market</label>
          <select id="city" value={city} onChange={(e) => setCity(e.target.value)}>
            {CITY_NAMES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </header>

      <div className="dashboard-grid">
        {/* ========== LEFT COLUMN: FORECAST & RECOMMENDATIONS ========== */}
        <section aria-label="Weather Recommendations">
          {weatherLoading && (
            <div aria-live="polite">
              <p className="muted" style={{ marginBottom: 12 }}>Analyzing forecast for {city}…</p>
              <div className="skeleton" style={{ height: 96 }} />
              <div className="skeleton" />
              <div className="skeleton" />
            </div>
          )}

          {!weatherLoading && weatherError && (
            <div className="notice error" role="alert">
              <p style={{ margin: "0 0 10px" }}>{weatherError}</p>
              <button className="secondary small" onClick={() => loadWeather(city)}>Try again</button>
            </div>
          )}

          {!weatherLoading && weather && weather.stale && (
            <div className="notice warn">
              <strong>Offline Cache:</strong> Weather service isn&apos;t responding. Showing forecast from{" "}
              {new Date(weather.fetchedAt).toLocaleString("en-CA", {
                timeZone: "America/Toronto",
                weekday: "short",
                hour: "numeric",
                minute: "2-digit",
              })}
              . Verify before confirming with clients.
            </div>
          )}

          {!weatherLoading && weather && ranked.length === 0 && (
            <div className="notice warn">
              No showing windows remaining in the current forecast for {city}. Check back tomorrow morning.
            </div>
          )}

          {!weatherLoading && weather && ranked.length > 0 && (
            <>
              {/* ----- Best times ----- */}
              <div className="section-head">
                <h2>Top Windows for {city}</h2>
                <span className="muted">Ranked by comfort &amp; rain risk</span>
              </div>

              {top3.map((s, i) => (
                <div className={`card ${i === 0 ? "hero-card" : ""}`} key={s.date + s.slotStart}>
                  <div className="row">
                    <div>
                      {i === 0 && <span className="best-tag">★ Best Overall Window</span>}
                      <div className="slot-title">
                        {prettyDate(s.date)} · {s.label}
                      </div>
                    </div>
                    <span className={`badge ${s.rating}`}>{ratingText(s.rating)}</span>
                  </div>
                  <div className="muted" style={{ marginTop: 6 }}>{s.reason}</div>
                </div>
              ))}

              {/* ----- Week ahead ----- */}
              <div className="section-head" style={{ marginTop: 32 }}>
                <h2>7-Day Outlook</h2>
              </div>
              <div className="days">
                {days.map((d) => {
                  const best = bestForDay(d.date);
                  return (
                    <div className="card day-card" key={d.date}>
                      <div className="day-name">{prettyDate(d.date)}</div>
                      <div className="temp-range">
                        <strong>{d.high}°</strong> <span className="muted">/ {d.low}°C</span>
                      </div>
                      <div className="muted rain-stat">Rain: {d.maxRainChance}%</div>
                      <div style={{ marginTop: 10 }}>
                        {best ? (
                          <span className={`badge ${best.rating}`}>{best.label}</span>
                        ) : (
                          <span className="muted" style={{ fontSize: "0.8rem" }}>No slots left</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* ----- All slots, collapsible ----- */}
              <details className="all-slots-accordion">
                <summary>
                  <span>View all {ranked.length} ranked time slots</span>
                  <span className="muted">Best to worst ▾</span>
                </summary>
                <div className="accordion-body">
                  {ranked.map((s, i) => (
                    <div className="card compact-card" key={s.date + s.slotStart}>
                      <div className="row">
                        <span>
                          <span className="rank-num">#{i + 1}</span>{" "}
                          <strong>{prettyDate(s.date)}</strong>, {s.label}
                        </span>
                        <span className={`badge ${s.rating}`}>{ratingText(s.rating)}</span>
                      </div>
                      <div className="muted" style={{ marginTop: 4 }}>{s.reason}</div>
                    </div>
                  ))}
                </div>
              </details>
            </>
          )}
        </section>

        {/* ========== RIGHT COLUMN: BOOKING & SAVED SHOWINGS ========== */}
        <aside className="sidebar" aria-label="Manage Showings">
          {/* ----- Save a showing ----- */}
          <div className="card form-card">
            <div className="row" style={{ marginBottom: 4 }}>
              <h2 style={{ margin: 0 }}>Book a Showing</h2>
              <span className="city-pill">{city}</span>
            </div>
            <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
              We&apos;ll track the forecast and alert you if conditions drop.
            </p>

            <label htmlFor="address">Property address</label>
            <input
              id="address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. 12 Maple Street"
              autoComplete="street-address"
            />

            <label htmlFor="agent">Agent name</label>
            <input
              id="agent"
              value={agentName}
              onChange={(e) => setAgentName(e.target.value)}
              placeholder="e.g. Jane Smith"
            />

            <div className="form-row-2">
              <div>
                <label htmlFor="date">Date</label>
                <input id="date" type="date" value={date} min={now.date} onChange={(e) => setDate(e.target.value)} />
              </div>

              <div>
                <label htmlFor="slot">Time slot</label>
                <select id="slot" value={slotStart} onChange={(e) => setSlotStart(Number(e.target.value))}>
                  {SLOT_STARTS.map((s) => (
                    <option key={s} value={s}>{slotLabel(s)}</option>
                  ))}
                </select>
              </div>
            </div>

            {formError && <div className="notice error" role="alert">{formError}</div>}
            {formSuccess && <div className="notice success">{formSuccess}</div>}

            <button className="primary-btn" onClick={saveShowing} disabled={saving}>
              {saving ? "Saving…" : "Save Showing"}
            </button>
          </div>

          {/* ----- Upcoming saved showings ----- */}
          <div style={{ marginTop: 28 }}>
            <div className="section-head">
              <h2>Upcoming Showings</h2>
              {showings.length > 0 && <span className="count-pill">{showings.length}</span>}
            </div>

            {showingsLoading && <p className="muted">Loading saved showings…</p>}

            {!showingsLoading && showingsError && (
              <div className="notice error" role="alert">
                <p style={{ margin: "0 0 8px" }}>{showingsError}</p>
                <button className="secondary small" onClick={loadShowings}>Try again</button>
              </div>
            )}

            {!showingsLoading && !showingsError && flaggedCount > 0 && (
              <div className="notice error" role="alert">
                <strong>Weather Alert:</strong>{" "}
                {flaggedCount === 1
                  ? "1 showing now has a worse forecast. Consider rescheduling."
                  : `${flaggedCount} showings now have a worse forecast. Consider rescheduling.`}
              </div>
            )}

            {!showingsLoading && !showingsError && showings.length === 0 && (
              <div className="empty-state">
                <p style={{ margin: "0 0 4px", fontWeight: 600 }}>No upcoming showings</p>
                <p className="muted" style={{ margin: 0 }}>
                  Add a property above to monitor its weather window automatically.
                </p>
              </div>
            )}

            {!showingsLoading &&
              showings.map((s) => (
                <div className={`card showing-card ${s.flagged ? "flagged-card" : ""}`} key={s.id}>
                  <div className="row" style={{ alignItems: "flex-start" }}>
                    <div>
                      <strong className="showing-address">{s.address}</strong>
                      <div className="muted" style={{ marginTop: 2 }}>
                        {s.city} · {prettyDate(s.date)}, {s.slotLabel}
                      </div>
                      <div className="muted">Agent: {s.agentName}</div>
                    </div>
                    <button
                      className="icon-btn"
                      onClick={() => deleteShowing(s.id)}
                      aria-label={`Remove ${s.address}`}
                      title="Remove showing"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="showing-forecast">
                    {s.current ? (
                      <>
                        <span className={`badge ${s.current.rating}`}>{ratingText(s.current.rating)}</span>
                        <span className="muted">{s.current.reason}</span>
                      </>
                    ) : (
                      <span className="muted">
                        {s.forecastFailed
                          ? "Forecast unavailable right now."
                          : "Forecast unlocks within 7 days of showing."}
                      </span>
                    )}
                  </div>

                  {s.flagged && (
                    <div className="notice error" style={{ margin: "10px 0 0", fontSize: "0.85rem" }}>
                      Forecast has deteriorated since booking.
                    </div>
                  )}
                </div>
              ))}
          </div>
        </aside>
      </div>
    </main>
  );
}