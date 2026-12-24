# Live database backup

Phase 2, step 1. The procedure is built and tested on a temporary database. **It has not been run on the live database.**

## How it works

1. A GitHub workflow is started by hand. It never runs by itself, and only from `main`.
2. It connects only to a server that proves, with Supabase's certificate, that it is Supabase. Otherwise it stops before signing in.
3. It checks who answered: the login `trade_backup`, in the project the app uses, on one lasting connection. It also checks what the login may do. It reads Postgres's own register of everything a login owns or was given. That register must show the 29 application tables and the `public` schema, read only, and nothing else. Rights that everyone has are checked too, and rights that everyone would get on future tables, sequences and schemas.
4. It reads all 29 application tables inside one read-only transaction, so all records are from the same moment.
5. It restores the copy into a separate temporary database on the same machine: Postgres 17, like the live one.
6. It compares a fingerprint of every record with the original. If one value differs, it stops and there is no file.
7. It locks the copy in one encrypted file, opens that file again to check it, and deletes the open copy.

The workflow log shows no records, names or counts, because this repository is public.

## The backup login

`app/db/supabase/backup-login.sql` makes a login named `trade_backup`, only for this job.

- It can read the 29 application tables. It cannot change, delete or maintain them, create tables, pass its access on or manage the database.
- It cannot read the sign-in accounts. The account ids it needs are in the `profile` table.
- It may read every account's rows (`bypassrls`). Without that, the access rules would hide them and the backup would be incomplete. It gives no right to any other table.
- Its password is random and expires after two days.
- The file refuses to run if the login already exists, because an existing login may have old rights. Run `backup-login-remove.sql` first. If the login was ever given a right somewhere else, Postgres refuses to remove it and names the place.

Making and removing this login changes the live database's logins, not its tables or records. It needs the owner's yes.

**What it can still do.** Postgres allows this to every login, and it cannot be taken from one login alone:

- Make temporary tables. They disappear when the connection ends, and hold only what the login can read.
- Store a "large object", a loose file inside the database that no app table uses. This would last. The tool then refuses the login, and it cannot be removed until the object is deleted, so it is noticed.
- Change its own password and its own settings.

The backup itself runs in a read-only transaction and does none of this. None of it can change the application's tables or records.

## Steps, only after the owner's yes

1. In Supabase's SQL editor, run `backup-login.sql`. It shows a password once. Do not save the query's result anywhere else.
2. In GitHub (Settings → Secrets and variables → Actions), add three secrets:

| Name | Value |
|---|---|
| `BACKUP_DB_URL` | Supabase → Connect → Session pooler address, unchanged. Leave `[YOUR-PASSWORD]` in it. The tool uses only the server and project from it, never the main login |
| `BACKUP_DB_PASSWORD` | The password from step 1. Never the main database password |
| `BACKUP_PASSWORD` | Made by a password manager: random, 32 characters or more. Keep it in the password manager, away from the database password. If you lose it, the backup cannot be opened |

3. Start the Backup workflow with **check only**. It tests the real server and the login, and copies nothing. Look at the result first.
4. Start it again with **make the backup**, best while the market is closed.
5. Download `trade-disk-backup` from the finished run. GitHub deletes it after one day.
6. Delete the run and the three secrets, and run `backup-login-remove.sql` in Supabase.

## Limits

- **Very private file:** it holds all your records and also `app_secret`, the app's saved keys. Treat it like a password.
- **Download:** while the file is on GitHub, any signed-in GitHub user can download it. They cannot open it without the password.
- **Password:** the tool refuses short, repetitive or reused passwords. It cannot know if a password is really random.
- **Sign-in accounts** (email and password logins) stay with Supabase. To rebuild in a new project, the accounts must be created there with the same ids first.
- **Structure:** the tables and access rules come from `app/db/supabase`, not from the backup. Settings of Supabase itself are not included.
- **Certificate:** `supabase-ca.crt` is Supabase's public root certificate, from its official download address, valid until April 2031. SHA-256 `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`.
- **Not tested yet:** the real Supabase server. The tests use a local Postgres 17 whose administrator is no superuser, as in Supabase. The "check only" run is there to find out. If Supabase differs, the tool stops and nothing is copied.

## Tests

`app/test/database.test.mjs` proves on a real temporary Postgres 17:

- Records changed during the copy are not in it. One different value, a damaged file, hidden rows or an unknown table stops it.
- The backup login is refused every kind of write on every table, and the sign-in accounts.
- The tool refuses any login that can do more: extra rights in any schema, `MAINTAIN`, owning 18 kinds of object, passing access on, rights on other databases, settings or future tables, and an access rule of its own. Rights given to everyone are tested too, on what exists now and on what is made later.
- What the login can still do is tested as well, so this document is not a guess.
- A wrong certificate, a wrong server name, a missing certificate or no encryption stops the connection.
- Nothing is overwritten, errors show no records, and only the encrypted file is left.
