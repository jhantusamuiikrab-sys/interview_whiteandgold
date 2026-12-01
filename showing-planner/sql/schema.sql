-- Run this once in Supabase -> SQL Editor.

-- 1) Weather cache: one row per city, so Open-Meteo is not called on every page load.
create table if not exists weather_cache (
  city        text primary key,
  data        jsonb not null,                 -- the hourly forecast we care about
  fetched_at  timestamptz not null default now()
);

-- 2) Saved showings.
create table if not exists showings (
  id            uuid primary key default gen_random_uuid(),
  address       text not null check (char_length(address) between 3 and 200),
  agent_name    text not null check (char_length(agent_name) between 2 and 100),
  city          text not null check (city in ('Brampton','Mississauga','Toronto','Vaughan','Oakville','Milton')),
  showing_date  date not null,
  slot_start    int  not null check (slot_start in (10, 12, 14, 16)),  -- slot is 2 hours long
  booked_score  int,          -- forecast score when it was booked (0-100), used to detect "turned bad"
  created_at    timestamptz not null default now()
);

create index if not exists showings_date_idx on showings (showing_date, slot_start);

-- 3) Security (Row Level Security).
-- We turn RLS ON and add NO policies. That means the public "anon" key can read/write nothing.
-- Only our server (API routes) talks to the database, using the DATABASE_URL (postgres role bypasses RLS).
alter table weather_cache enable row level security;
alter table showings      enable row level security;
