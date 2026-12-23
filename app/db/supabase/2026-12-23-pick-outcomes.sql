-- One row per stock a screener surfaced: the price at the first 5-minute bar after it was
-- first seen (never before 09:35 ET, never outside market hours), the day's close, the high/low in between, and SPY over the same minutes
-- (SPY is stored by the labels job as a normal label row). Feeds the scorecard. Runs as the
-- caller, so row security limits it to their own rows. Compact arrays keep the reply small:
-- [day, screener, ticker, entry, close, high, low, adr, spy_entry, spy_close]
create or replace function public.radar_pick_outcomes(p_since text default '2000-01-01')
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_array(r.day, r.screener, r.ticker, e.o, l.close, m.hi, m.lo,
      (r.card->>'adr')::float8, s.o, s.close) order by r.day), '[]'::jsonb)
  from radar_register r
  join radar_snapshot_label l using (owner_id, day, ticker)
  cross join lateral (
    select (b->>'o')::float8 o, (b->>'t')::bigint t from jsonb_array_elements(l.bars) b
    where (b->>'t')::bigint >= greatest(extract(epoch from r.first_seen), extract(epoch from (r.day || ' 09:35')::timestamp at time zone 'America/New_York'))
      and (b->>'t')::bigint < extract(epoch from (r.day || ' 16:00')::timestamp at time zone 'America/New_York')
      and (b->>'v')::float8 > 0
    order by (b->>'t')::bigint limit 1) e
  cross join lateral (
    select max((b->>'h')::float8) hi, min((b->>'l')::float8) lo from jsonb_array_elements(l.bars) b
    where (b->>'t')::bigint >= e.t) m
  left join lateral (
    select (b->>'o')::float8 o, sl.close from radar_snapshot_label sl, jsonb_array_elements(sl.bars) b
    where sl.owner_id = r.owner_id and sl.day = r.day and sl.ticker = 'SPY' and (b->>'t')::bigint = e.t limit 1) s on true
  where r.day >= p_since
$$;
revoke all on function public.radar_pick_outcomes(text) from public, anon;
grant execute on function public.radar_pick_outcomes(text) to authenticated, service_role;
