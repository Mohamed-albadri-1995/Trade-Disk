-- Takes the backup's login away again (backup-login.sql). No table or record is changed.
revoke all on all tables in schema public from trade_backup;
revoke all on schema public from trade_backup;
drop role trade_backup;
