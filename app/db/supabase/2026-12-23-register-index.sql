-- How many stocks each screener found each day, from the live register ('now') and the old
-- desk's record ('old'): [source, key, day, count]. Feeds the Registers screen. Applied 2026-12-23.
create or replace function public.radar_register_index() returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_array(src, k, day, n)), '[]'::jsonb) from (
    select 'now' src, screener k, day, count(*) n from radar_register group by screener, day
    union all select 'old', screen, day, count(*) from radar_history group by screen, day) x
$$;
revoke all on function public.radar_register_index() from public, anon;
grant execute on function public.radar_register_index() to authenticated, service_role;
