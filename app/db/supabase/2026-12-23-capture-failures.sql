-- Captures that failed (analysis or day result), so gaps in the data can be seen.
create table if not exists public.radar_capture_failure (
  owner_id uuid not null references public.profile(id) on delete cascade,
  day text not null, ticker text not null, kind text not null,
  reason text, detail text, failed_at timestamptz not null default now(),
  primary key (owner_id, day, ticker, kind)
);
alter table public.radar_capture_failure enable row level security;
drop policy if exists radar_capture_failure_own on public.radar_capture_failure;
create policy radar_capture_failure_own on public.radar_capture_failure for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.radar_capture_failure from anon;
grant select, insert, update, delete on public.radar_capture_failure to authenticated;
