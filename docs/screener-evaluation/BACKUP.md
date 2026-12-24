# Live database backup

Phase 2, step 1. The procedure is built and tested on a temporary database. **It has not been run on the live database.**

## How it works

1. A GitHub workflow is started by hand. It never runs by itself, and only from `main`.
2. It reads all 29 application tables inside one read-only transaction. All records are from the same moment. The database refuses any change through it.
3. It restores the copy into a separate temporary database on the same machine.
4. It compares a fingerprint of every record with the original. If one value differs, it stops and there is no file.
5. It locks the copy in one encrypted file, opens that file again to check it, and deletes the open copy.

The workflow log shows no records, names or counts, because this repository is public.

## What you need

It uses the database password, not the service-role key. The service-role key reads one page per request, so it cannot give one moment.

Three secrets in GitHub (Settings → Secrets and variables → Actions), for this one run:

| Name | Value |
|---|---|
| `BACKUP_DB_URL` | Supabase → Connect → Session pooler address. Leave `[YOUR-PASSWORD]` in it |
| `BACKUP_DB_PASSWORD` | The database password. If you do not know it, reset it in Supabase. No code in this repository uses it |
| `BACKUP_PASSWORD` | A new long password for the file, 20 characters or more. Make it random. If you lose it, the backup cannot be opened |

Best time: while the market is closed.

## Afterwards

1. Download `trade-disk-backup` from the finished run. GitHub deletes it after one day.
2. Delete the run and the three secrets.
3. Reset the database password again.

## Limits

- **Download:** while the file is on GitHub, any signed-in GitHub user can download it. They cannot open it without the password, so the password must be strong.
- **Sign-in accounts** (email and password logins) stay with Supabase. Only their ids are copied. To rebuild in a new project, the accounts must be created there with the same ids first.
- **Structure:** the tables and access rules come from `app/db/supabase`, not from the backup. Settings of Supabase itself are not included.
- **Connection:** it is encrypted, but the server's certificate is not checked.
- **Version:** the live database is Postgres 17. The restore test uses the version on the GitHub machine.

## Tests

`app/test/database.test.mjs` proves, on a real temporary Postgres: records changed during the copy are not in it; writing is refused; hidden rows, an unknown table, a damaged file or one different value stop it; nothing is overwritten; errors show no records; only the encrypted file is left.
