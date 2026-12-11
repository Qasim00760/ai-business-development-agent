-- AI Business Development Agent: database schema
-- Run once in Supabase: SQL Editor > New query > paste this file > Run

create extension if not exists pgcrypto;

create table if not exists campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'draft',
  target jsonb not null default '{}'::jsonb,
  offer text not null default '',
  qualification jsonb not null default '{}'::jsonb,
  sender jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  sample_message_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  status text not null default 'found',
  first_name text,
  last_name text,
  title text,
  seniority text,
  company text,
  domain text,
  industry text,
  company_size text,
  location text,
  linkedin_url text,
  email text,
  email_status text,
  source text not null default 'manual',
  external_id text,
  enrichment jsonb not null default '{}'::jsonb,
  summary text,
  signals text,
  priority int not null default 0,
  qualification jsonb not null default '{}'::jsonb,
  last_contacted_at timestamptz,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists leads_campaign_idx on leads(campaign_id, status);
create unique index if not exists leads_campaign_email_uidx on leads(campaign_id, lower(email)) where email is not null;

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  lead_id uuid not null references leads(id) on delete cascade,
  direction text not null,
  kind text not null,
  status text not null default 'draft',
  subject text,
  body text,
  message_id text,
  in_reply_to text,
  classification text,
  classification_note text,
  scheduled_at timestamptz,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists messages_lead_idx on messages(lead_id, created_at);
create index if not exists messages_due_idx on messages(status, scheduled_at);
create unique index if not exists messages_message_id_uidx on messages(message_id) where message_id is not null;

create table if not exists meetings (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  lead_id uuid not null references leads(id) on delete cascade,
  start_time timestamptz not null,
  end_time timestamptz,
  booking_uid text,
  meeting_url text,
  status text not null default 'booked',
  created_at timestamptz not null default now()
);

create table if not exists events (
  id bigint generated always as identity primary key,
  campaign_id uuid references campaigns(id) on delete cascade,
  lead_id uuid references leads(id) on delete cascade,
  agent text not null,
  action text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists events_campaign_idx on events(campaign_id, created_at desc);

create table if not exists app_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- Only the server talks to the database, using the secret key.
-- After this file, run 002_grants.sql so the server is allowed to use these tables.
alter table campaigns enable row level security;
alter table leads enable row level security;
alter table messages enable row level security;
alter table meetings enable row level security;
alter table events enable row level security;
alter table app_state enable row level security;
