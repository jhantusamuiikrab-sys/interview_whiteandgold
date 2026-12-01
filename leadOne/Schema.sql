-- Run once in Supabase: SQL Editor > New query > paste > Run

create table if not exists leads (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  phone       text not null unique,   -- stored as +1XXXXXXXXXX; UNIQUE blocks duplicates
  email       text,
  source      text not null check (source in ('website','instagram','facebook','phone','referral')),
  budget      numeric check (budget >= 0),
  looking_for text,
  status      text not null default 'new'
              check (status in ('new','contacted','qualified','closed_won','closed_lost')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists lead_notes (
  id         uuid primary key default gen_random_uuid(),
  lead_id    uuid not null references leads(id) on delete cascade,
  note       text not null,
  created_at timestamptz not null default now()
);

create index if not exists leads_status_idx     on leads (status);
create index if not exists leads_source_idx     on leads (source);
create index if not exists leads_created_at_idx on leads (created_at desc);
create index if not exists lead_notes_lead_idx  on lead_notes (lead_id);

-- RLS on with no policies: Supabase's public (anon) key cannot touch these tables.
-- The server connects directly with the database URL, so it is not affected.
alter table leads      enable row level security;
alter table lead_notes enable row level security;
