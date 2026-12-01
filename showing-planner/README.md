# Showing Day Planner

Pick a GTA city, see the week ahead, get the best days/times for a showing, and save planned showings.

- **Name:** YOUR FULL NAME
- **Email:** YOUR EMAIL
- **Live app:** https://YOUR-APP.vercel.app
- **Repo:** https://github.com/YOU/showing-day-planner
- **Video:** YOUR VIDEO LINK

## Run locally
1. `npm install`
2. In Supabase, open **SQL Editor** and run `sql/schema.sql`.
3. Copy `.env.example` to `.env.local` and paste your Supabase `DATABASE_URL` (use the **pooler** connection string).
4. `npm run dev` then open http://localhost:3000
5. Tests: `npm test`

## What makes a slot good or bad
Slots are 2 hours (10–12, 12–2, 2–4, 4–6). Each starts at 100 points and loses points for:
- **Rain chance** (up to -40) and **actual rain** (-15 for 0.2 mm+, -30 for 2 mm+): wet shoes, muddy floors, fewer visitors, bad photos. This matters most.
- **Thunderstorm** (-40), **freezing rain** (-35), **snow** (-25), **fog** (-10).
- **Temperature**: comfortable is 15–25°C. Below 15 loses 1.2 per degree, above 25 loses 2 per degree (capped at 25).
- **Wind** over 20 km/h (up to -20): doors, signs, comfort.

Score 75+ = Great, 55–74 = OK, below 55 = Poor. Each slot gets a one-line reason such as "Dry and 12°C, light wind".
These numbers are my judgment, not science. All of them are in `lib/recommend.ts` and easy to tune.

## Saved showings
Each showing stores the forecast score at booking time. It is flagged if the forecast is now Poor (and wasn't), or the score dropped by 20+ points. Showings more than 7 days away show "No forecast yet".

## Caching
Browser -> `/api/weather` -> Supabase `weather_cache` -> Open-Meteo (only if the cache is older than 60 minutes).
So Open-Meteo is called at most once per hour per city (max 144 calls/day for 6 cities), no matter how many people use the app.
If Open-Meteo is down, the app shows the last cached forecast with a warning. If there is no cache at all, the user sees a clear error and a "Try again" button.

## Toronto time
Open-Meteo is asked for `timezone=America/Toronto`, so forecast hours are already Toronto local time. "Today" and "now" are also computed in `America/Toronto`, so slots that already ended are hidden correctly for any user.

## Security
The database URL is only used in server API routes and never sent to the browser. Row Level Security is on for both tables with no policies, so the public Supabase key can't read or write anything. No secrets are in the repo.

## Assumptions / skipped / next steps
- No login, so anyone can see and remove showings (the task said no login needed).
- Slot hours are fixed; the forecast uses Open-Meteo's best model only.
- Next: login with agent accounts, edit/move a showing, email/SMS alert when a forecast turns bad, geocoding for more cities, rate limiting on the API.

## How I used AI
I used Claude to help write the code. (EDIT THIS: write in your own words what the AI got wrong and what you changed, for example the Supabase direct connection not working on Vercel, or a scoring rule you tuned.)
