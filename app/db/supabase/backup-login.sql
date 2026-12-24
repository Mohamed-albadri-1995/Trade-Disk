-- The backup's own login: it can read the application tables, read no others and change none. Run in Supabase's SQL editor
-- shortly before a backup; the answer is a new random password, shown once. backup-login-remove.sql takes it away.
-- "bypassrls" lets it read every account's rows. It gives no right to any table that is not listed here,
-- and no right to change anything. The tool checks all this itself and refuses a login that can do more.
-- It never takes over an existing login: that one could still have old rights.
begin;
do $$ declare pw text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); begin
  if exists (select from pg_roles where rolname = 'trade_backup') then raise exception 'trade_backup already exists: run backup-login-remove.sql first'; end if;
  create role trade_backup;
  execute format('alter role trade_backup login bypassrls noinherit connection limit 3 password %L valid until %L', pw, now() + interval '2 days');
  perform set_config('trade_backup.password', pw, false);
end $$;
alter role trade_backup set default_transaction_read_only = on;
grant usage on schema public to trade_backup;
grant select on public.profile, public.app_secret, public.app_setting, public.source_group, public.radar_groups, public.radar_market, public.radar_stock, public.journal_account, public.setup, public.trade, public.day_note, public.review_note, public.radar_shortlist, public.radar_screener, public.radar_screen_catalog, public.radar_history, public.radar_history_outcome, public.radar_register, public.radar_signal_outcome, public.radar_capture_failure, public.radar_snapshot, public.radar_snapshot_market, public.radar_snapshot_facts, public.radar_snapshot_label, public.lab_strategy, public.lab_strategy_version, public.lab_backtest, public.lab_playbook, public.polygon_bars to trade_backup;
commit;
select current_setting('trade_backup.password') as backup_db_password;
