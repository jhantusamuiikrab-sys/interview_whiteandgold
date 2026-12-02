# Leads API

A small REST API for a GTA real estate team that receives leads from their website, Instagram, Facebook ads, phone calls and referrals. Every lead lands in one place, duplicates are blocked, and agents can filter leads, move them through a pipeline and add notes.

- **Live API base URL:** `https://lead-generation-swart.vercel.app/`
- **Stack:** Next.js (App Router) + TypeScript, Supabase PostgreSQL (`pg`), Zod, Vitest, Vercel
- **Dashboard:** a small demo UI served at `/` (see [Dashboard](#dashboard-and-the-api-key))

## Project structure

```
app/api/leads/route.ts          POST create, GET list (filters + pagination)
app/api/leads/[id]/route.ts     GET one, PATCH status/note, DELETE (extra)
app/api/health/route.ts         database connectivity check
app/api/dashboard/[...path]/    server-side proxy used by the demo dashboard
app/lib/auth.ts                 x-api-key check
app/lib/db.ts                   PostgreSQL connection pool
app/lib/validation.ts           Zod schemas + Canadian phone normalization
Schema.sql                      tables, constraints, indexes, RLS
tests/                          Vitest tests
```

## Run locally

1. `npm install`
2. In Supabase open **SQL Editor**, paste the contents of `Schema.sql` and run it.
3. Copy `.env.sample.env` to `.env.local` and fill in:
   - `DATABASE_URL` – Supabase → Project Settings → Database → Connection string
   - `API_KEY` – any long random string (e.g. `openssl rand -hex 32`)
4. `npm run dev` → http://localhost:3000

## Run the tests

```bash
npm test            # run once
npm run test:watch  # watch mode
```

The tests mock the database (`pg`), so they need no Supabase connection or env vars. They cover auth, validation, phone normalization, duplicates (409), pagination maths, filters, status transitions, 404s, transaction rollback on errors, and the dashboard proxy.

## Authentication

Every request to `/api/leads` and `/api/leads/:id` must send `x-api-key: <key>`.

| Case | Response |
|---|---|
| Missing or wrong key | `401` `{ "success": false, "message": "Unauthorized" }` |
| `API_KEY` not configured on the server | `500` |

`GET /api/health` is open on purpose (no lead data; used for uptime checks).

## Response format

Every response has `success` (`true`/`false`). Successes add `data`; failures add `message` (and `errors` for validation problems). Lists also add `pagination`.

## Endpoints

### `POST /api/leads`
Required: `name`, `phone`, `source` (`website` | `instagram` | `facebook` | `phone` | `referral`). Optional: `email`, `budget` (number, CAD), `looking_for`.

```bash
curl -X POST https://lead-generation-swart.vercel.app/api/leads \
  -H "x-api-key: YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"name":"Priya Sharma","phone":"(416) 555-0199","source":"website","budget":750000,"looking_for":"3-bed detached in Brampton"}'
```
`201 Created`
```json
{
  "success": true,
  "message": "Lead created successfully",
  "data": {
    "id": "0b8e…", "name": "Priya Sharma", "phone": "+14165550199", "email": null,
    "source": "website", "budget": "750000", "looking_for": "3-bed detached in Brampton",
    "status": "new", "created_at": "…", "updated_at": "…"
  }
}
```
Errors: `400` validation failed / invalid phone · `401` bad key · `409` phone already exists.
(`budget` comes back as a string because Postgres `numeric` is serialized as text to avoid precision loss.)

### `GET /api/leads`
Query params: `status`, `source`, `page` (default `1`), `limit` (default `10`, max `100`). Newest first.

```bash
curl "https://YOUR-APP.vercel.app/api/leads?status=new&source=website&page=1&limit=10" -H "x-api-key: YOUR_KEY"
```
`200 OK`
```json
{
  "success": true,
  "data": [ { "id": "0b8e…", "name": "Priya Sharma", "status": "new" } ],
  "pagination": { "page": 1, "limit": 10, "total": 1, "totalPages": 1, "hasNextPage": false, "hasPreviousPage": false }
}
```
Errors: `400` invalid `page`, `limit`, `status` or `source`.

### `GET /api/leads/:id`
Returns the lead plus its notes (newest first).
```json
{ "success": true, "data": { "id": "0b8e…", "name": "Priya Sharma", "status": "contacted",
  "notes": [ { "id": "…", "lead_id": "0b8e…", "note": "Called, will call back Friday", "created_at": "…" } ] } }
```
Errors: `404` `{ "success": false, "message": "Lead not found" }`.

### `PATCH /api/leads/:id`
Send `status`, `note`, or both.
```bash
curl -X PATCH https://YOUR-APP.vercel.app/api/leads/LEAD_ID \
  -H "x-api-key: YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"status":"contacted","note":"Called, will call back Friday"}'
```
`200 OK`
```json
{ "success": true, "message": "Lead updated successfully",
  "data": { "id": "0b8e…", "status": "contacted", "updated_at": "…" },
  "note": { "id": "…", "note": "Called, will call back Friday", "created_at": "…" } }
```
Errors: `400` empty body / invalid status / transition not allowed (e.g. `"Cannot change status from closed_won to new"`) · `404` lead not found.

### Extras (not in the brief)
- `DELETE /api/leads/:id` – deletes a lead and its notes (`404` if missing).
- `GET /api/health` – `200` if the database responds, `503` if not.

## Decisions and assumptions

**Duplicates.** The phone number identifies a person. It is normalized to `+1XXXXXXXXXX`, so `(416) 555-0199`, `416.555.0199` and `+1 416 555 0199` are the same lead. The `phone` column is `UNIQUE`, so the database itself rejects duplicates, even when two requests arrive at the same instant (no check-then-insert race). The API maps that to `409`. The same person with a *different* number is treated as a new lead, and emails are not unique (families share them).

**Phone numbers.** Accepts 10 digits, or 11 starting with `1`, in any format. Area code and exchange must start with 2–9 (NANP rule). Anything else → `400`.

**Status changes.** Leads start as `new`. Going backwards is not allowed, and closed leads stay closed.

| From | Allowed next status |
|---|---|
| `new` | `contacted`, `qualified`, `closed_lost` |
| `contacted` | `qualified`, `closed_won`, `closed_lost` |
| `qualified` | `closed_won`, `closed_lost` |
| `closed_won`, `closed_lost` | none |

Re-sending the current status is accepted and changes nothing (safe to retry). Notes can be added at any status, including closed. `new → closed_won` is blocked because a lead must be contacted first; `new → closed_lost` is allowed (spam, wrong number, not interested).

**Transactions.** `PATCH` runs in one transaction: `BEGIN` → `SELECT … FOR UPDATE` → update → insert note → `COMMIT` (`ROLLBACK` on any error). The row lock stops two agents changing the same lead at once, and the status and note are saved together or not at all.

**Errors.** `400` bad input · `401` missing/wrong key · `404` not found · `409` duplicate · `500` unexpected (details are logged server-side, never returned).

**Pagination.** Page/limit (default 10, max 100), newest first, with `total`, `totalPages` and next/previous flags, so a list of thousands never comes back in one response. Filters are parameterized SQL, and there are indexes on `status`, `source` and `created_at`.

**Notes** live in their own `lead_notes` table so agents can add many over time. Adding a note also bumps the lead's `updated_at`.

**Secrets.** `DATABASE_URL` and `API_KEY` are environment variables only. RLS is enabled on both tables with no policies, so Supabase's public `anon` key cannot read them; the server connects directly with the database URL.

## Dashboard and the API key

The demo dashboard calls `/api/dashboard/...`, a server-side proxy that adds the `x-api-key` header, so the key never reaches the browser. **Trade-off:** the proxy has no login, so anyone who can open the dashboard can read and change leads without a key. That is fine for a demo, not for production (see below).

## Known limitations

- Malformed JSON bodies and non-UUID ids (`/api/leads/abc`) currently fall through to `500` instead of `400`/`404`.
- Offset pagination gets slower on very deep pages.
- The dashboard proxy has no auth, path allowlist, rate limit or body-size limit.

## What I'd do with more time

- Fix the two `500` cases above (validate UUIDs, catch JSON parse errors).
- Put the dashboard behind a login, or remove the proxy and the extra `DELETE` endpoint.
- Cursor (keyset) pagination, rate limiting, search by name, and editing other fields (name, phone, budget).
- Integration tests against a real test database (current tests mock `pg`), plus CI on GitHub.
- Constant-time API-key comparison and per-client keys that can be revoked.

## How I used AI

I used Claude to scaffold the project and then reviewed and trimmed it myself. Its first version was large and over-engineered, so I simplified it into a smaller structure that I could explain end to end. AI also helped draft tests and the dashboard UI.

Where it got things wrong or needed my changes:
- The generated project was bloated, so I cut it down to the simpler version above.
- Some generated tests did not pass at first and I had to debug them by hand.
- Several security gaps (no auth on the dashboard proxy, no path allowlist, rate limiting or body-size limit) were not handled, so I documented them above rather than pretend they were solved.

