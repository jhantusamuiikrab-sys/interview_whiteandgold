import { NextResponse } from "next/server";
import { pool } from "../../../lib/db";
import { getWeather } from "../../../lib/weather";
import { CITIES } from "../../../lib/cities";
import { torontoNow } from "../../../lib/time";
import {
  SLOT_STARTS,
  SLOT_LENGTH,
  getSlot,
  slotLabel,
  forecastTurnedBad,
  type Hour,
  type SlotResult,
} from "../../../lib/recommend";

export const dynamic = "force-dynamic";

// GET /api/showings -> upcoming showings + their current forecast
export async function GET() {
  try {
    const now = torontoNow();
    const { rows } = await pool.query(
      `select id, address, agent_name, city, to_char(showing_date, 'YYYY-MM-DD') as date,
              slot_start, booked_score
       from showings where showing_date >= $1
       order by showing_date, slot_start`,
      [now.date]
    );

    // Slots that already finished today are not "upcoming".
    const upcoming = rows.filter(
      (r) => r.date > now.date || r.slot_start + SLOT_LENGTH > now.hour
    );

    // Get the forecast once per city (it comes from the cache, so it's cheap).
    const forecasts: Record<string, Hour[] | null> = {};
    for (const city of Array.from(new Set(upcoming.map((r) => r.city as string)))) {
      try {
        forecasts[city] = (await getWeather(city)).hours;
      } catch {
        forecasts[city] = null; // forecast unavailable, we still show the showing
      }
    }

    const showings = upcoming.map((r) => {
      const hours = forecasts[r.city];
      const current: SlotResult | null = hours ? getSlot(hours, r.date, r.slot_start) : null;
      return {
        id: r.id,
        address: r.address,
        agentName: r.agent_name,
        city: r.city,
        date: r.date,
        slotStart: r.slot_start,
        slotLabel: slotLabel(r.slot_start),
        current, // null = no forecast yet (e.g. more than 7 days away)
        forecastFailed: hours === null,
        flagged: forecastTurnedBad(r.booked_score, current),
      };
    });

    return NextResponse.json({ showings });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "We couldn't load saved showings." }, { status: 500 });
  }
}

// POST /api/showings -> save a new showing
export async function POST(request: Request) {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const address = String(body.address ?? "").trim();
  const agentName = String(body.agentName ?? "").trim();
  const city = String(body.city ?? "");
  const date = String(body.date ?? "");
  const slotStart = Number(body.slotStart);

  // Validate everything on the server (never trust the browser).
  if (address.length < 3 || address.length > 200)
    return NextResponse.json({ error: "Please enter the property address." }, { status: 400 });
  if (agentName.length < 2 || agentName.length > 100)
    return NextResponse.json({ error: "Please enter the agent's name." }, { status: 400 });
  if (!CITIES[city])
    return NextResponse.json({ error: "Please choose a valid city." }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date).getTime()))
    return NextResponse.json({ error: "Please choose a valid date." }, { status: 400 });
  if (!SLOT_STARTS.includes(slotStart))
    return NextResponse.json({ error: "Please choose a time slot." }, { status: 400 });

  const now = torontoNow();
  if (date < now.date || (date === now.date && slotStart + SLOT_LENGTH <= now.hour))
    return NextResponse.json({ error: "That time has already passed." }, { status: 400 });

  // Remember how good the forecast was when it was booked, so we can detect changes later.
  let bookedScore: number | null = null;
  try {
    const { hours } = await getWeather(city);
    bookedScore = getSlot(hours, date, slotStart)?.score ?? null;
  } catch {
    // Weather is down: still let the agent save the showing.
  }

  try {
    await pool.query(
      `insert into showings (address, agent_name, city, showing_date, slot_start, booked_score)
       values ($1, $2, $3, $4, $5, $6)`,
      [address, agentName, city, date, slotStart, bookedScore]
    );
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "We couldn't save the showing. Please try again." }, { status: 500 });
  }
}

// DELETE /api/showings?id=...
export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id))
    return NextResponse.json({ error: "Invalid id." }, { status: 400 });
  try {
    await pool.query("delete from showings where id = $1", [id]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "We couldn't delete the showing." }, { status: 500 });
  }
}
