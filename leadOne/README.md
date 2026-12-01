# Leads API

A small REST API for managing real estate leads, built for a GTA real estate team that gets leads from their website, Instagram, Facebook ads, phone calls and referrals. Every lead lands in one place, duplicates are blocked, and agents can filter leads, update their status and add notes.

**Live API:** `https://YOUR-APP.vercel.app`  
**Dashboard (same URL):** `https://YOUR-APP.vercel.app/`

## Tech stack
- **Next.js 16** (App Router) with **TypeScript**: API route handlers in `app/api`, React dashboard in `app/page.tsx`
- **Supabase PostgreSQL** through the `pg` driver
- **Zod** for input validation
- **Vitest** for tests
- **Vercel** for hosting

## Project structure
```
app/
  api/
    leads/route.ts           POST create, GET list (filters + pagination)
    leads/[id]/route.ts      GET one, PATCH status/note, DELETE
    dashboard/[...path]/     server-side proxy used by the dashboard (adds the API key)
    health/route.ts          database connectivity check
  lib/
    auth.ts                  x-api-key check
    db.ts                    PostgreSQL connection pool
    validation.ts            Zod schemas, phone normalization
  page.tsx                   dashboard (list, filters, create, update)
supabase/schema.sql          tables, constraints, indexes
tests/                       Vitest tests
```

## Run locally
1. `npm install`
2. In Supabase open **SQL Editor**, paste `supabase/schema.sql` and run it.
3. Copy `.env.sample.env` to `.env.local` and fill in:
   - `DATABASE_URL`: Supabase > Project Settings > Database > Connection string
   - `API_KEY`: any long random string
4. `npm run dev`, then open http://localhost:3000

## Run tests
```bash
npm test          # run once
npm run test:watch
```

## Authentication
Every request to `/api/leads` and `/api/leads/:id` must include the header `x-api-key: <your key>`.

| Case | Result |
|---|---|
| Missing or wrong key | `401` `{ "success": false, "message": "Unauthorized" }` |
| `API_KEY` not set on the server | `500` |

## Response format
Every response has `success` (true or false). Successful responses add `data`, failures add `message` (and `errors` for validation problems).

## Endpoints

### POST /api/leads
Creates a lead. Required: `name`, `phone`, `source` (`website`, `instagram`, `facebook`, `phone`, `referral`). Optional: `email`, `budget` (number, CAD), `looking_for`.

```bash
curl -X POST https://YOUR-APP.vercel.app/api/leads \
  -H "x-api-key: YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"name":"Priya Sharma","phone":"(416) 555-0199","source":"website","budget":750000,"looking_for":"3-bed detached in Brampton"}'
```
`201`
```json
{
  "success": true,
  "message": "Lead created successfully",
  "data": {
    "id": "0b8e...", "name": "Priya Sharma", "phone": "+14165550199", "email": null,
    "source": "website", "budget": "750000", "looking_for": "3-bed detached in Brampton",
    "status": "new", "created_at": "...", "updated_at": "..."
  }
}
```
Errors: `400` validation failed or invalid phone, `409` phone already exists, `401` bad key.

### GET /api/leads
Query: `status`, `source`, `page` (default 1), `limit` (default 10, max 100). Newest first.

```bash
curl "https://YOUR-APP.vercel.app/api/leads?status=new&source=website&page=1&limit=10" -H "x-api-key: YOUR_KEY"
```
`200`
```json
{
  "success": true,
  "data": [ { "id": "0b8e...", "name": "Priya Sharma", "status": "new" } ],
  "pagination": { "page": 1, "limit": 10, "total": 1, "totalPages": 1, "hasNextPage": false, "hasPreviousPage": false }
}
```
Errors: `400` invalid page, limit, status or source.

### GET /api/leads/:id
Returns the lead with its notes (newest first). `404` if it does not exist.
```json
{ "success": true, "data": { "id": "0b8e...", "name": "Priya Sharma", "status": "contacted",
  "notes": [ { "id": "...", "lead_id": "0b8e...", "note": "Called, will call back Friday", "created_at": "..." } ] } }
```

### PATCH /api/leads/:id
Send a `status`, a `note`, or both.
```bash
curl -X PATCH https://YOUR-APP.vercel.app/api/leads/LEAD_ID \
  -H "x-api-key: YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"status":"contacted","note":"Called, will call back Friday"}'
```
`200`
```json
{ "success": true, "message": "Lead updated successfully", "data": { "status": "contacted" }, "note": { "note": "Called, will call back Friday" } }
```
Errors: `400` validation failed or status change not allowed, `404` lead not found.

### DELETE /api/leads/:id
Deletes a lead and its notes. `404` if it does not exist. (Extra, not required by the brief.)

### GET /api/health
Checks the database connection. `200` when connected, `503` when not.

## Decisions and assumptions

**Duplicates.** The phone number identifies a person. It is normalized to `+1XXXXXXXXXX`, so `(416) 555-0199`, `416.555.0199` and `+1 416 555 0199` are the same lead. The `phone` column has a `UNIQUE` constraint, so the database itself blocks duplicates, even when two requests arrive at the same moment. The API turns that into `409`. Same person on a different phone number is treated as a new lead.

**Phone numbers.** Accepts 10 digits, or 11 digits starting with 1, in any format. The area code and exchange must start with 2 to 9. Anything else returns `400`.

**Status changes.** A lead starts as `new`. Allowed moves:

| From | Can move to |
|---|---|
| `new` | `contacted`, `qualified`, `closed_lost` |
| `contacted` | `qualified`, `closed_won`, `closed_lost` |
| `qualified` | `closed_won`, `closed_lost` |
| `closed_won`, `closed_lost` | nothing (closed leads stay closed) |

Going backwards is not allowed. Sending the lead's current status is accepted and changes nothing. Notes can still be added at any status.

**Transactions.** `PATCH` runs inside an explicit transaction (`BEGIN`, `SELECT ... FOR UPDATE`, update, insert note, `COMMIT`, with `ROLLBACK` on any error). The row lock stops two agents changing the same lead at once, and the status change and note are saved together or not at all.

**Errors.** `400` bad input, `401` missing or wrong key, `404` lead not found, `409` duplicate phone, `500` unexpected error (details are logged on the server, not sent to the caller).

**Pagination.** Page and limit (default 10, max 100), newest first, with total count and next/previous flags. Filters on `status` and `source` use parameterized SQL.

**Notes.** Stored in their own `lead_notes` table, so agents can add many over time. Adding a note also updates the lead's `updated_at`.

**Secrets.** The database URL and API key are environment variables, never in code. The database also has Row Level Security enabled with no policies, so Supabase's public key cannot read the tables.

## Dashboard and the API key
The dashboard does not call `/api/leads` directly. It calls `/api/dashboard/...`, a server-side proxy that adds the `x-api-key` header, so the key never reaches the browser.

Trade-off: the proxy itself has no login, so anyone who can open the dashboard can use it. That is acceptable for a demo; in production the dashboard would sit behind a login.

## What I skipped / would do with more time
- A login for the dashboard, and removing or protecting the proxy and the extra `DELETE` endpoint
- Cursor-based pagination for very large tables (offset gets slower as pages go deeper)
- Rate limiting, search by name, and tests against a real test database
- Updating a lead's other fields (name, phone, budget)

## How I used AI 
1. I Used Claude to create this project . But the project is not oprimized and less code . Claude give me one massy project. But as I use claude regularly I change it to comperatively simplier efficient version. That's help me to reduce the time. 
2. Some test cases is not working properly manually need to figure that
3. There more things need to improve but that is not happened:-
 - Authentication – No login/session verification; anyone can access the dashboard proxy.
 - Rate limiting – No restriction on request frequency, allowing abuse or API overload.
 - Path allowlisting – No restriction on which backend routes the proxy can forward requests to.
 - Input validation – Request bodies and IDs are forwarded without strict validation.
 - Request size limiting – No maximum request body size, allowing excessively large payloads.