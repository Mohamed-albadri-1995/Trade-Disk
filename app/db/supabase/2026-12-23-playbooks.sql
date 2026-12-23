-- Playbooks, a note on each strategy version, and what a Journal trade was based on.
-- Additive only. To undo: drop table public.lab_playbook; alter table public.lab_strategy_version
-- drop column note; alter table public.trade drop column links, drop column entry_time,
-- drop column exit_date, drop column exit_time, drop column exit_reason;
create table if not exists public.lab_playbook (
  owner_id uuid not null references public.profile(id) on delete cascade,
  id text not null, name text not null, description text not null default '',
  status text not null default 'draft' check (status in ('draft','testing','paper','proven','retired')),
  config jsonb not null,                             -- pinned screener rules + strategy version + settings
  runs jsonb not null default '[]',                  -- ids of the supporting tests
  criteria jsonb not null default '{}', history jsonb not null default '[]',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (owner_id, id)
);
alter table public.lab_playbook enable row level security;
drop policy if exists lab_playbook_own on public.lab_playbook;
create policy lab_playbook_own on public.lab_playbook for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.lab_playbook from anon;
grant select, insert, update, delete on public.lab_playbook to authenticated;
alter table public.lab_strategy_version add column if not exists note text;
alter table public.trade add column if not exists links jsonb, add column if not exists entry_time text,
  add column if not exists exit_date text, add column if not exists exit_time text, add column if not exists exit_reason text;
