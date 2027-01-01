# The engine enforces the lock, and output still reaches the covered page

**Status:** on hold. Thirl has no lock screen, launch screen or automatic lock, and an unlocked vault stays open until Thirl closes. The reasoning below is kept for when a lock is planned again.

While Thirl is locked, the engine refuses every call except unlocking, continuing without the vault, reading output, resizing, and the replies that a terminal sends by itself. It recognises those replies by their exact form. The page only shows the lock screen, and stays covered until the engine confirms an unlock.

The page still reads and draws the output of hidden sessions, as it does for hidden tabs. The engine holds only 1 MB for each session, and a host has to wait when that is full. So hosts do not stall, and the last lines are there after unlocking. The cost is that hidden output is in the page's memory while Thirl is locked. The lock protects against a person who sits down at the computer, not against malware or a debugger that runs as the user.

## Consequences

- Programs such as `vim` and `tmux` ask the terminal questions, for example where the cursor is. The page sends the answers through the same call as typing, so refusing all input would stall them.
- The page must not show, select, copy or read out anything from a session while Thirl is locked.
- The text of a session outlives the session. Continuing without the vault therefore closes the tabs of all sessions, and when the engine crashes while locked, the new one starts locked.
- Only an unlocked vault can be locked. Someone who forgot the master password and continued without the vault would otherwise lose every session after 15 minutes. Without an unlocked vault, nothing locks by itself.

## Considered options

- **Hold back the output in the engine:** the page would learn nothing new while locked, but hosts would stall, output would be lost, or 100 sessions would need much more memory.
- **Lock only in the page:** simpler, but the page is untrusted, and a mistake there would let input through.
