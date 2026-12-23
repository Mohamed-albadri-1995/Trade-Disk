-- Trade-Disk: three Radar tables that were made straight in the hosted database, before they had
-- a file here. This file only records them so the repository can rebuild the whole database.
-- They already exist live: do NOT run it there.
create table if not exists public.radar_history (
  day text not null,
  facts jsonb,
  first_seen timestamp with time zone,
  first_seen_min integer,
  found_mins_from_open integer,
  owner_id uuid not null,
  run_from text,
  run_to text,
  screen text not null,
  src text,
  ticker text not null,
  foreign key (owner_id) references public.profile(id) on delete cascade,
  primary key (owner_id, screen, day, ticker)
);
alter table public.radar_history enable row level security;
create policy radar_history_own on public.radar_history for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create table if not exists public.radar_history_outcome (
  atr14 double precision,
  day text not null,
  down_r double precision,
  entry_price double precision,
  hh double precision,
  ll double precision,
  or_high double precision,
  or_low double precision,
  owner_id uuid not null,
  src text not null,
  ticker text not null,
  up_r double precision,
  variant text not null,
  foreign key (owner_id) references public.profile(id) on delete cascade,
  primary key (owner_id, src, day, ticker, variant)
);
alter table public.radar_history_outcome enable row level security;
create policy radar_history_outcome_own on public.radar_history_outcome for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create table if not exists public.radar_screen_catalog (
  days integer,
  filters jsonb,
  first_day text,
  last_day text,
  maps_to text,
  members integer,
  mirror_of text,
  name text not null,
  owner_id uuid not null,
  run_from text,
  run_to text,
  screen text not null,
  src text,
  status text not null default 'paused'::text,
  foreign key (owner_id) references public.profile(id) on delete cascade,
  primary key (owner_id, screen)
);
alter table public.radar_screen_catalog enable row level security;
create policy radar_screen_catalog_own on public.radar_screen_catalog for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create index if not exists radar_history_screen_day_idx on public.radar_history (owner_id, screen, day);
create index if not exists radar_history_outcome_day_idx on public.radar_history_outcome (owner_id, src, day);
