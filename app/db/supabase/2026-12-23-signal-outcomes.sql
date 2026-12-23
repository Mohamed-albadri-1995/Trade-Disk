-- What happened after each signal, for day trades and for holds of 1 to 20 sessions
-- (core/research.mjs), and which version of a screener's rules found a stock.
alter table public.radar_register add column if not exists rules text;
create table if not exists public.radar_signal_outcome (
  owner_id uuid not null references public.profile(id) on delete cascade,
  day text not null, screener text not null, ticker text not null,
  rules text, through text, complete boolean not null default false,
  o jsonb not null, computed_at timestamptz not null default now(),
  primary key (owner_id, day, screener, ticker)
);
alter table public.radar_signal_outcome enable row level security;
drop policy if exists radar_signal_outcome_own on public.radar_signal_outcome;
create policy radar_signal_outcome_own on public.radar_signal_outcome for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.radar_signal_outcome from anon;
grant select, insert, update, delete on public.radar_signal_outcome to authenticated;
