-- Leads API schema. Run in the Supabase SQL editor (or `supabase db push`).

create table if not exists public.leads (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 1 and 200),
  -- Stored in E.164 (+1XXXXXXXXXX). UNIQUE is what prevents duplicate leads.
  phone        text not null unique
               check (phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  email        text check (email is null or email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  source       text not null
               check (source in ('website', 'instagram', 'facebook', 'phone', 'referral')),
  budget       numeric(12, 2) check (budget is null or budget >= 0),  -- CAD
  looking_for  text check (looking_for is null or char_length(looking_for) <= 500),
  status       text not null default 'new'
               check (status in ('new', 'contacted', 'qualified', 'closed_won', 'closed_lost')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.lead_notes (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references public.leads (id) on delete cascade,
  note        text not null check (char_length(btrim(note)) between 1 and 2000),
  created_at  timestamptz not null default now()
);

-- List endpoint: newest first, optionally filtered by status / source.
create index if not exists leads_created_at_idx on public.leads (created_at desc, id desc);
create index if not exists leads_status_created_idx on public.leads (status, created_at desc);
create index if not exists leads_source_created_idx on public.leads (source, created_at desc);
create index if not exists lead_notes_lead_id_idx on public.lead_notes (lead_id, created_at desc);

-- Lock the tables down for Supabase's public REST/GraphQL API (anon/authenticated roles).
-- The Next.js API talks to Postgres directly with the DATABASE_URL role, which bypasses RLS,
-- so no policies are needed: with RLS on and no policies, the public Supabase API sees nothing.
alter table public.leads enable row level security;
alter table public.lead_notes enable row level security;
