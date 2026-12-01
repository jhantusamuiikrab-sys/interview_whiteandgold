import { NextResponse } from "next/server";
import { getWeather } from "../../../lib/weather";
import { CITIES } from "../../../lib/cities";

export const dynamic = "force-dynamic";

// GET /api/weather?city=Toronto
export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city") ?? "";
  if (!CITIES[city]) {
    return NextResponse.json({ error: "Please choose a valid city." }, { status: 400 });
  }
  try {
    const data = await getWeather(city);
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "We couldn't load the forecast right now. Please try again in a minute." },
      { status: 502 }
    );
  }
}
