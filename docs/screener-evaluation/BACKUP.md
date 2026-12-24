# Live database backup

Phase 2, step 1. The procedure is built and tested on a temporary database. **It has not been run on the live database.**

## How it works

1. A GitHub workflow is started by hand. It never runs by itself, and only from `main`.
2. It connects only to a server that proves, with Supabase's certificate, that it is Supabase. Otherwise it stops before signing in.
3. It checks its own login. If the login can do more than read the application tables, it stops.
4. It reads all 29 application tables inside one read-only transaction, so all records are from the same moment.
5. It restores the copy into a separate temporary database on the same machine: Postgres 17, like the live one.
6. It compares a fingerprint of every record with the original. If one value differs, it stops and there is no file.
7. It locks the copy in one encrypted file, opens that file again to check it, and deletes the open copy.

The workflow log shows no records, names or counts, because this repository is public.

## The backup login

`app/db/supabase/backup-login.sql` makes a login named `trade_backup`, only for this job.

- It can read the 29 application tables. It cannot write, delete, create anything or manage the database.
- It cannot read the sign-in accounts. The account ids it needs are in the `profile` table.
- It may read every account's rows (`bypassrls`). Without that, the access rules would hide them and the backup would be incomplete. It gives no right to any other table.
- Its password is random and new each time, and expires after two days.

Making and removing this login changes the live database's logins, not its tables or records. It needs the owner's yes.

## Steps, only after the owner's yes

1. In Supabase's SQL editor, run `backup-login.sql`. It shows a password once. Do not save the query's result anywhere else.
2. In GitHub (Settings → Secrets and variables → Actions), add three secrets:

| Name | Value |
|---|---|
| `BACKUP_DB_URL` | Supabase → Connect → Session pooler address, unchanged. Leave `[YOUR-PASSWORD]` in it. The tool uses only the server and project from it, never the main login |
| `BACKUP_DB_PASSWORD` | The password from step 1. Never the main database password |
| `BACKUP_PASSWORD` | Made by a password manager: random, 32 characters or more. Keep it in the password manager, away from the database password. If you lose it, the backup cannot be opened |

3. Start the Backup workflow, best while the market is closed.
4. Download `trade-disk-backup` from the finished run. GitHub deletes it after one day.
5. Delete the run and the three secrets, and run `backup-login-remove.sql` in Supabase.

## Limits

- **Download:** while the file is on GitHub, any signed-in GitHub user can download it. They cannot open it without the password.
- **Password:** the tool refuses short, repetitive or reused passwords. It cannot know if a password is really random.
- **Sign-in accounts** (email and password logins) stay with Supabase. To rebuild in a new project, the accounts must be created there with the same ids first.
- **Structure:** the tables and access rules come from `app/db/supabase`, not from the backup. Settings of Supabase itself are not included.
- **Certificate:** `supabase-ca.crt` is Supabase's public root certificate, from its official download address, valid until April 2031. SHA-256 `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`.
- **Not tested yet:** the real Supabase server. The tests use a local Postgres 17 whose administrator is no superuser, as in Supabase. If Supabase differs, the tool stops and nothing is copied.

## Tests

`app/test/database.test.mjs` proves on a real temporary Postgres 17:

- Records changed during the copy are not in it. One different value, a damaged file, hidden rows or an unknown table stops it.
- The backup login is refused every kind of write on every table, and the sign-in accounts. The tool refuses 16 kinds of login that can do more.
- A wrong certificate, a wrong server name, a missing certificate or no encryption stops the connection.
- Nothing is overwritten, errors show no records, and only the encrypted file is left.
