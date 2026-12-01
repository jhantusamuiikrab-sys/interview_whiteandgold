# Leads API

REST API for collecting and managing real-estate leads. Next.js (App Router, TypeScript) on Vercel, Postgres on Supabase, tests with Jest.

## Run locally

```bash
npm i
cp .env.sample.env .env      # then fill in DATABASE_URL and API_KEY
# run supabase/migrations/20261201000000_create_leads.sql in the Supabase SQL editor (once)
npm run dev                  # http://localhost:3000
```

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Supabase Postgres connection string (use the pooler URI on Vercel) |
| `API_KEY` | Value callers must send in the `x-api-key` header |
| `DASHBOARD_ENABLED` | Optional. Enables the demo dashboard UI in production (see "Dashboard" below) |

## Run the tests

```bash
npm test                # Jest, no database or network needed (the DB layer is mocked)
npm run test:coverage
```

Tests cover auth (missing / wrong / unconfigured key), validation (phone formats, bad email, bad enums, negative budget, bad JSON), duplicates, every allowed and forbidden status transition, pagination edge cases, malformed ids, SQL-injection attempts in filters, and DB failures (500 without leaking details).

## Endpoints

Every endpoint needs the `x-api-key` header. All responses are JSON: `{ "success": true, ... }` or `{ "success": false, "message": "...", ... }`.

| Method | Path | Success |
| --- | --- | --- |
| POST | `/api/leads` | 201 |
| GET | `/api/leads?status=&source=&page=&limit=` | 200 |
| GET | `/api/leads/:id` | 200 (lead + `notes`) |
| PATCH | `/api/leads/:id` | 200 |
| GET | `/api/health` | 200 (no key; DB check) |

```bash
# Create
curl -X POST $BASE/api/leads -H "x-api-key: $KEY" -H "content-type: application/json" \
  -d '{"name":"Jane Doe","phone":"(416) 555-0123","email":"jane@example.com","source":"website","budget":750000,"looking_for":"3-bed detached in Brampton"}'
# 201 {"success":true,"message":"Lead created successfully","data":{"id":"<uuid>","name":"Jane Doe","phone":"+14165550123","email":"jane@example.com","source":"website","budget":750000,"looking_for":"3-bed detached in Brampton","status":"new","created_at":"...","updated_at":"..."}}

# List (newest first)
curl "$BASE/api/leads?status=new&source=website&page=1&limit=10" -H "x-api-key: $KEY"
# 200 {"success":true,"data":[...],"pagination":{"page":1,"limit":10,"total":42,"totalPages":5,"hasNextPage":true,"hasPreviousPage":false}}

# Get one
curl $BASE/api/leads/<uuid> -H "x-api-key: $KEY"
# 200 {"success":true,"data":{...lead,"notes":[{"id":"...","lead_id":"...","note":"...","created_at":"..."}]}}

# Update status and/or add a note
curl -X PATCH $BASE/api/leads/<uuid> -H "x-api-key: $KEY" -H "content-type: application/json" \
  -d '{"status":"contacted","note":"Called, will ring back Friday"}'
# 200 {"success":true,"message":"Lead updated successfully","data":{...lead},"note":{...}}
```

Error examples:

```
401 {"success":false,"message":"Unauthorized"}                                   missing/wrong key
400 {"success":false,"message":"Validation failed","errors":{"fieldErrors":{"source":["Source must be one of: ..."]}}}
400 {"success":false,"message":"Cannot change status from closed_won to new","allowed_transitions":[]}
404 {"success":false,"message":"Lead not found"}
409 {"success":false,"message":"A lead with this phone number already exists","existing_lead_id":"<uuid>"}
```

## Decisions

- **Duplicates.** A person is identified by phone number. Phones are normalized to E.164 (`+14165550123`) before saving, so `416-555-0123`, `(416) 555 0123` and `+1 416.555.0123` are the same lead. `phone` is `UNIQUE` in Postgres and the insert uses `ON CONFLICT DO NOTHING`, so two simultaneous submissions can't both win. A duplicate gets **409** with `existing_lead_id`, so the caller can `PATCH` a note onto the existing lead rather than losing the new context. Not handled: same person with a different phone number, or the same email on different phones.
- **Phone validation.** Accepts 10 digits or 11 starting with `1`, any punctuation; area code and exchange must start with 2-9. It validates the North American format, not that the area code is actually Canadian.
- **Status changes.** `new → contacted | qualified | closed_lost`, `contacted → qualified | closed_won | closed_lost`, `qualified → closed_won | closed_lost`. `closed_won` and `closed_lost` are final, and nothing goes back to `new`. A disallowed move returns 400 with the allowed targets. Re-sending the current status is a harmless no-op. Notes can still be added to closed leads. The row is locked (`FOR UPDATE`) inside a transaction so concurrent updates can't skip the rules.
- **Errors.** 400 bad input / bad JSON / malformed id, 401 missing or wrong key, 404 unknown lead, 409 duplicate, 500 anything unexpected (generic message, details only in server logs). The API key is compared in constant time; a server with no `API_KEY` set returns 500 and never lets requests through.
- **Pagination.** `page` + `limit` (default 10, max 100), newest first with `id` as tie-breaker, indexes on `created_at` / `status` / `source`. Out-of-range pages return an empty list, not an error.
- **Money / timestamps.** `budget` is `numeric(12,2)` CAD, returned as a number. Timestamps are `timestamptz`, set by the database/API. `status`, `id` and timestamps sent by the client are ignored.
- **Database.** `supabase/migrations/` holds the tables, CHECK constraints, indexes and row-level security. The app uses a direct Postgres connection; RLS is on with no policies so Supabase's public REST API exposes nothing.

## Dashboard and `DELETE`

The repo also contains a small dashboard (`app/page.tsx`) and `DELETE /api/leads/:id`; neither is part of the spec. The dashboard calls `/api/dashboard/*`, a proxy that adds the server's API key, which would bypass authentication for anyone on the internet. So the proxy is **only on outside production unless `DASHBOARD_ENABLED=true`**, and it only forwards `/leads` and `/leads/:id`. Leave it unset on the public deployment.

## Skipped / next steps

Cursor (keyset) pagination for very large tables, rate limiting, per-client API keys (hashed in the DB), merging duplicates instead of rejecting, fuzzy duplicate matching on email/name, an OpenAPI spec, and integration tests against a real Postgres.

## How I used AI

_Replace this with your own account before submitting. The reviewers ask for at least one thing the AI got wrong._ Things that really did need fixing in the first version of this project: route files imported `../../lib/*` (wrong relative path, the build would fail), the tests asserted behaviour the code didn't have (phone normalizer throwing vs returning `null`, different auth messages), a malformed JSON body returned 500, a non-UUID id caused a Postgres error (500), there was no SQL in the repo, and `.env` wasn't git-ignored.
