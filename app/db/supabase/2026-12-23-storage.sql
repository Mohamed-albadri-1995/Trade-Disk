-- The database's size in MB, for the storage gauge and the collection safety stop. Applied 2026-12-23.
create or replace function public.radar_storage_mb() returns numeric language sql stable security invoker set search_path = public as $$
  select round(pg_database_size(current_database()) / 1048576.0, 1)
$$;
revoke all on function public.radar_storage_mb() from public, anon;
grant execute on function public.radar_storage_mb() to authenticated, service_role;
