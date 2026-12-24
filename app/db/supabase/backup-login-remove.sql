-- Takes the backup's login away again (backup-login.sql). No table or record is changed.
-- If it was ever given a right somewhere else, Postgres refuses the last line and names the place; nothing is then removed.
begin;
revoke all on all tables in schema public from trade_backup;
revoke all on schema public from trade_backup;
drop role trade_backup;
commit;
