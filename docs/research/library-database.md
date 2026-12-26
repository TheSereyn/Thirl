# A store for the library: SQLite or a JSON file

Research for [#68](https://github.com/TheSereyn/Thirl/issues/68), done on 26 December 2026. "Measured" means a throwaway program on .NET 11 (SDK 11.0.101) in the Linux dev container, with other work running beside it. Read the times as rough sizes, not as benchmarks. Nothing was run on Windows.

## Recommendation

**Keep the library in one JSON file, written through `PrivateTextFile`. Do not add SQLite now.**

SQLite through `Microsoft.Data.Sqlite` works on .NET 11 and would be a sound choice. But a few thousand connections do not need it. The JSON file already has the lock between copies, the safe write and the file permissions. It adds no package and no native code, and it makes backup and restore simple.

This is advice. The owner decides, and **SQLite is not an approved dependency**. If the owner prefers it, [What SQLite would need](#what-sqlite-would-need) lists the conditions.

Choose SQLite instead if version 1 must hold tens of thousands of connections, keep a history of sessions, or save something many times a second.

## Comparison

| | JSON through `PrivateTextFile` | SQLite |
|---|---|---|
| New packages | None | 7, one of them native code |
| 5,000 connections on disk (measured) | 1.7 MB | 1.3 MB |
| Read them all (measured) | 50 to 110 ms | 50 to 85 ms |
| Change one (measured) | 80 to 110 ms, the whole file is rewritten | 3 to 5 ms, the first one 29 ms |
| Two copies at once | Works, one waits for the other | Works, one waits for the other |
| Learning of the other copy's change | Watch the file, or compare a revision number | Poll `PRAGMA data_version` |
| Consistent copy | Read the text under the lock | Backup API or `VACUUM INTO` |
| Replacing it on restore | One atomic move under the lock | Must not replace a file that is in use |
| Readable by the user only | Done already | Needs care, see below |
| Damage | Broken JSON is noticed, a changed letter in a name is not | A broken page is noticed, a changed letter in a name is not |
| Rules such as "this folder exists" | Our code checks them after reading | The database can enforce them |
| Work on the thread | Reading and writing the file are asynchronous | All calls block |

## Packages, versions and licences

`Microsoft.Data.Sqlite` 11.0.1 is the current version. A restore brings these ([its nuspec](https://api.nuget.org/v3-flatcontainer/microsoft.data.sqlite/11.0.1/microsoft.data.sqlite.nuspec), and the measured lock file):

| Package | Version | Licence |
|---|---|---|
| `Microsoft.Data.Sqlite` | 11.0.1 | MIT |
| `Microsoft.Data.Sqlite.Core` | 11.0.1 | [MIT](https://api.nuget.org/v3-flatcontainer/microsoft.data.sqlite.core/11.0.1/microsoft.data.sqlite.core.nuspec) |
| `SQLitePCLRaw.bundle_e_sqlite3` | 3.0.5 | [Apache 2.0](https://api.nuget.org/v3-flatcontainer/sqlitepclraw.bundle_e_sqlite3/3.0.5/sqlitepclraw.bundle_e_sqlite3.nuspec) |
| `SQLitePCLRaw.config.e_sqlite3` | 3.0.5 | [Apache 2.0](https://api.nuget.org/v3-flatcontainer/sqlitepclraw.config.e_sqlite3/3.0.5/sqlitepclraw.config.e_sqlite3.nuspec) |
| `SQLitePCLRaw.core` | 3.0.5 | [Apache 2.0](https://api.nuget.org/v3-flatcontainer/sqlitepclraw.core/3.0.5/sqlitepclraw.core.nuspec) |
| `SQLitePCLRaw.provider.e_sqlite3` | 3.0.5 | [Apache 2.0](https://api.nuget.org/v3-flatcontainer/sqlitepclraw.provider.e_sqlite3/3.0.5/sqlitepclraw.provider.e_sqlite3.nuspec) |
| `SQLite` (the native library) | [3.53.4](https://api.nuget.org/v3-flatcontainer/sqlite/3.53.4/sqlite.nuspec) | [Public domain](https://sqlite.org/copyright.html) |

- Microsoft does not own or maintain SQLitePCLRaw. It is a [community library](https://learn.microsoft.com/ef/core/what-is-new/ef-core-11.0/breaking-changes#microsoftdatasqlite-breaking-changes).
- The [SQLitePCLRaw 3.0 notes](https://github.com/ericsink/SQLitePCL.raw/blob/main/v3.md) say that the native library comes from `SourceGear.sqlite3`. That is out of date: 3.0.5 depends on `SQLite`.
- `Microsoft.Data.Sqlite` 11 targets [`net10.0` only](https://learn.microsoft.com/ef/core/what-is-new/ef-core-11.0/breaking-changes#microsoftdatasqlite-breaking-changes), which .NET 11 can use. It restored, built and ran (measured).

### The native library that comes by default is not the best one

`SQLite` [3.55.0](https://sqlite.org/releaselog/3_55_0.html) is the current version (7 December 2026), and 3.53.4 is the default. A direct reference to `SQLite` 3.55.0 replaces it, and worked (measured). There are two reasons to do that:

- **Older Linux versions.** The `linux-x64` file in 3.53.4 needs glibc 2.34. The one in 3.55.0 needs 2.28 (measured with `readelf`). .NET 11 itself supports [glibc 2.27](https://github.com/dotnet/core/blob/main/release-notes/11.0/supported-os.md). With the default, the library would not load on some systems where the rest of the engine runs.
- **Security fixes.** SQLite lists [ten CVEs fixed in 3.54.0](https://sqlite.org/cves.html), after 3.53.4. Most need hostile SQL or full-text search, which Thirl would not have. A few need only a hostile database file, which matters if a restored backup contains one. `dotnet list package --vulnerable` reported nothing for 3.53.4 (measured), so our check would not have told us.

The [WAL-reset bug](https://sqlite.org/wal.html), which could damage a database used by two processes, was fixed in 3.51.3. Both versions have the fix.

### Self-contained, AppImage and Windows

- A self-contained publish with Thirl's flags works for `linux-x64` and `win-x64` (measured). The result ran on Linux.
- Thirl publishes a single file. [Only managed DLLs go inside it](https://learn.microsoft.com/dotnet/core/deploying/single-file/overview#native-libraries), so `libe_sqlite3.so` (1.5 MB) or `e_sqlite3.dll` (2.0 MB) sits beside the engine.
- `electron-builder.yml` copies everything in the engine's folder except `.pdb` files, so the native library should reach the AppImage. **Not verified:** no AppImage was built, and the Windows file was not run.
- On Windows it is one more DLL to sign.

## Two copies of Thirl at once

Nothing in the main process stops a second copy, and both use the same data folder.

**JSON.** `ChangeAsync` reads, changes and writes while it holds the lock, so no change is lost. Two processes each made 20 changes to a file with 5,000 entries, and all 40 arrived, in 5.1 seconds, about 130 ms each (measured). A copy waits up to 5 seconds for the lock. A change must be applied to the text that was just read, not to a list that the engine kept in memory.

To learn of a change, there are two parts:

- `FileSystemWatcher` tells quickly. It [can lose events](https://learn.microsoft.com/dotnet/api/system.io.filesystemwatcher) when its buffer overflows, so it is a hint only.
- A revision number in the file says for sure whether something changed. Check it on a hint and when the window gets focus.

**SQLite.** One writer works at a time, and others wait.

- In [WAL mode](https://sqlite.org/wal.html), readers and the writer do not block each other. All processes must be on one computer: WAL does not work on a network file system. That matters for a home folder on a network share.
- In rollback-journal mode (`DELETE`), a writer blocks readers for a moment.
- Two processes made 400 changes without a loss in both modes: 3.4 seconds with WAL, 17.6 with `DELETE` (measured).
- `Microsoft.Data.Sqlite` [retries when the database is busy](https://learn.microsoft.com/dotnet/standard/data/sqlite/database-errors), for 30 seconds by default. It [sleeps 150 ms](https://github.com/dotnet/efcore/blob/v11.0.1/src/Microsoft.Data.Sqlite.Core/SqliteCommand.cs) between tries. Its [async methods run synchronously](https://learn.microsoft.com/dotnet/standard/data/sqlite/async).
- [`PRAGMA data_version`](https://sqlite.org/pragma.html#pragma_data_version) changes when another connection, also in another process, commits. It says that something changed, not what. Only values from the same connection can be compared, so one connection must stay open.
- [`sqlite3_update_hook`](https://sqlite.org/c3ref/update_hook.html) is set on one connection. It is no way to hear about the other copy.

Neither store settles what happens when both copies edit the same connection. That is a product rule.

## A consistent copy for a backup

**JSON.** `ReadAsync` returns the whole text under the lock. That text goes into the encrypted backup, and no plain copy touches the disk. Restoring is one `ChangeAsync`, which a running second copy survives.

**SQLite.** Copying the file while it is in use [can give a damaged copy](https://sqlite.org/howtocorrupt.html). There are two safe ways:

- [`BackupDatabase`](https://learn.microsoft.com/dotnet/standard/data/sqlite/backup) copies as fast as possible and blocks other writers meanwhile. With WAL it worked while another connection had an open write, and left that write out (measured). It does [one step without a retry](https://github.com/dotnet/efcore/blob/v11.0.1/src/Microsoft.Data.Sqlite.Core/SqliteConnection.cs): with `DELETE` mode and an exclusive lock elsewhere it failed at once with error 5, busy (measured).
- [`VACUUM INTO`](https://sqlite.org/lang_vacuum.html) writes a consistent, compact copy without deleted content.

Both were tried here with a file, so a plain copy would be on the disk until it is encrypted. Restoring needs care: [replacing or renaming a database that is open](https://sqlite.org/howtocorrupt.html) gives undefined behaviour. The new content has to go in through SQLite.

## Upgrades, newer versions and damage

**JSON**

- Put a `version` number at the top. Check it on every read *and* inside every change, because a newer copy can upgrade the file while an older one runs.
- An upgrade is one `ChangeAsync`. A crash leaves the old file or the new one.
- A higher version means: do not write. The older Thirl would drop what it does not know.
- Broken JSON gives an error. A changed letter inside a name does not. A checksum would find that, but would also reject a file that the user edited.
- Do not use `startAgain: true` as `settings.json` does. It replaces a damaged file with an empty one and keeps one `.damaged` copy. That is too easy a way to lose a library.

**SQLite**

- [`PRAGMA user_version`](https://sqlite.org/pragma.html#pragma_user_version) is a free number for the application. It rolls back together with table changes in one transaction (measured), so an upgrade is all or nothing.
- [`PRAGMA application_id`](https://sqlite.org/pragma.html#pragma_application_id) marks the file as Thirl's.
- A file that is not a database gives [error 26](https://sqlite.org/rescode.html#notadb), and a broken one error 11. Opening is not enough to notice: with one page wiped, reading `user_version` still worked and reading the connections failed (measured).
- [`PRAGMA quick_check`](https://sqlite.org/pragma.html#pragma_quick_check) found the wiped page. It took 2 to 4 ms for 5,000 connections (measured), so it could run at each start. It did not notice a changed letter in a name.
- An empty file opens as a valid, empty database (measured). `user_version` 0 must therefore not be taken for a new library when one is expected.

## Only the user can read the files

**JSON.** `PrivateTextFile` creates the file, its temporary file and its lock file with mode 600. It sets the mode of the main file again on each read.

**SQLite.** Left alone, it makes files that others can read. The measured results, with a umask of 022:

| | Database | `-wal` and `-shm` | `-journal` |
|---|---|---|---|
| SQLite creates the database | 644 | 644 | 644 |
| We create it first, empty, with mode 600 | 600 | 600 | 600 |

- The extra files [take the mode of the database](https://github.com/sqlite/sqlite/blob/version-3.53.4/src/os_unix.c), so creating it first is enough. This is in the source, and the measurements agree.
- The same holds for copies: `BackupDatabase` and `VACUUM INTO` made a 644 file, and 600 when an empty 600 file was there first (measured).
- After a crash the `-wal` file stays and holds saved data. It [must stay with the database](https://sqlite.org/howtocorrupt.html). After a killed process, the next open recovered the last committed change (measured).

On Windows, `PrivateTextFile` relies on the access rights of the folder in the user's profile. SQLite's files would do the same. **Not verified** on Windows for either.

## Is a JSON file enough?

Yes, for the size on the map. The weak point is that each change rewrites the whole file, about 0.1 seconds for 5,000 connections. People make such changes by hand, one at a time. Two rules keep it that way:

- Moving, tagging or deleting several connections is one change, not one per connection.
- Nothing that happens often goes in this file, such as "last used" for each session. If that is wanted, it gets its own file.

Searching happens in memory in both cases, since the interface shows the whole library.

Moving to SQLite later stays possible: read the JSON once and fill the database. The library's interface in the engine should therefore not show how it is stored.

## What SQLite would need

If the owner chooses SQLite:

1. Approve `Microsoft.Data.Sqlite` 11.0.1, and a direct reference to `SQLite` 3.55.0 for the native part.
2. Follow SQLite's releases by hand. The vulnerability check did not report the fixes above.
3. Create the database file with mode 600 before opening it, and do the same for each copy.
4. Use WAL mode, and decide what to do for a data folder on a network share.
5. Keep one connection open for `data_version`, and run the blocking calls away from the engine's message loop.
6. Run `quick_check` at start.
7. Restore through SQLite, never by replacing the file.

## Effect on the plan

- [ADR 0004](../adr/0004-library-is-not-encrypted.md) says that connections are kept "in a plain database". Its decision, that the library is not encrypted, holds for both stores. With JSON the wording should become "a plain file".

## Questions for later tickets

- What happens when two copies edit or delete the same connection?
- Does an older Thirl open a newer library read-only, or not at all?
- What does the user see when the library is damaged, and does Thirl keep an earlier copy to go back to?
- May users edit the JSON by hand, as with `settings.json`? That decides whether a checksum is possible and how strict reading is.
- How large a library must Thirl be tested with? The numbers here are for 5,000 connections.

## Not verified

- Anything on Windows: running the native library, access rights, and `File.Move` over a file that another program, such as a virus scanner, holds open.
- An AppImage with the native library in it.
- Either store on a network share.
- Power loss. Only a killed process was tried, and only with SQLite.
- Memory use in the engine, which the map says is close to its limit.
