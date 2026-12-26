# What Electron reports about idle time, screen lock and sleep

Research for [#69](https://github.com/TheSereyn/Thirl/issues/69), 26 December 2026.

**Versions read:** Electron 45.8.2 (the version in `src/desktop/package-lock.json`), which is built on [Chromium 156.0.8078.159](https://github.com/electron/electron/blob/v45.8.2/DEPS). For Fedora 45: [Mutter 51.2](https://src.fedoraproject.org/rpms/mutter/blob/f45/f/mutter.spec), [GNOME Shell 51.2](https://src.fedoraproject.org/rpms/gnome-shell/blob/f45/f/gnome-shell.spec) and [KWin 6.8.4](https://src.fedoraproject.org/rpms/kwin/blob/f45/f/kwin.spec). Thirl does not use `powerMonitor` today.

**How sure this is:** almost everything here comes from reading source code at those versions. Two short runs in the dev container are marked "Run here". Nothing was tried on a real Windows or Fedora desktop. The [last section](#not-verified) lists what only a real machine can confirm.

## Short answer

| | Windows | Fedora, GNOME on Wayland | Fedora, KDE Plasma on Wayland |
|---|---|---|---|
| Idle time | Yes | Yes, from about 5 seconds up | Yes, from about 5 seconds up |
| Counts input outside Thirl | Yes, in the user's own Windows session | Yes, all input devices | Yes, all input devices |
| Stays at 0 while a video or similar keeps the screen awake | No | **Yes** | **Yes** |
| Screen lock event | Yes | No | No |
| Screen lock by asking repeatedly | Yes | **Yes** | **Yes** |
| Sleep and wake events | Yes, but the sleep handler may run late | Yes | Yes |
| Says so when it does not work | No | **No: it returns 0** | **No: it returns 0** |

- Thirl can lock on idle, on screen lock and on sleep on all three systems with Electron alone. No new dependency is needed.
- `getSystemIdleTime()` never reports a failure. It returns 0, which looks the same as "the user is busy". Thirl needs its own fallback, described [below](#how-thirl-can-tell-that-the-idle-time-cannot-be-trusted).
- Electron's documentation says that `lock-screen` is not available on Linux. That is true of the event. But `getSystemIdleState()` does return `locked` on GNOME and KDE.

## Windows

**Idle time.** Chromium calls `GetLastInputInfo` and subtracts it from `GetTickCount` ([idle_win.cc](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/base/idle/idle_win.cc)). Microsoft says that this covers [only the session that asked, not every session on the computer](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getlastinputinfo). So it counts input in any program of the signed-in user, and does not count another user's input. If the call fails, the result is 0.

An old report says that it [always returned 0 on Windows 10](https://github.com/electron/electron/issues/30126) with Electron 11. It was closed for inactivity, with no cause found.

**Lock and unlock.** Electron sends `lock-screen` and `unlock-screen` when Windows reports `WTS_SESSION_LOCK` and `WTS_SESSION_UNLOCK` for Thirl's own session ([electron_api_power_monitor_win.cc](https://github.com/electron/electron/blob/v45.8.2/shell/browser/api/electron_api_power_monitor_win.cc)). Two limits:

- Chromium registers for these messages in the background and [ignores the result](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/base/win/session_change_observer.cc). Microsoft says that registering [can fail when it happens before Remote Desktop Services has started](https://learn.microsoft.com/en-us/windows/win32/api/wtsapi32/nf-wtsapi32-wtsregistersessionnotification). Then no events arrive and nothing says so. This could matter only if Thirl started very early at sign-in.
- `getSystemIdleState()` returns `locked` when the session is locked or a screen saver is running. It [asks Windows once, the first time](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/base/win/lock_state.cc), and then follows the same messages. So it gives the right state at the start, but does not get round a failed registration.

**Sleep and wake.** Chromium registers for suspend and resume messages, [including on Modern Standby computers](https://github.com/chromium/chromium/blob/156.0.8078.159/base/power_monitor/power_monitor_device_source_win.cc). `resume` comes from `PBT_APMRESUMEAUTOMATIC`, which is sent [whether or not a user is present](https://learn.microsoft.com/en-us/windows/win32/power/pbt-apmresumeautomatic).

- Windows gives programs [about two seconds](https://learn.microsoft.com/en-us/windows/win32/power/pbt-apmsuspend) to handle `suspend`.
- On Windows 11 24H2 laptops, one report says that the `suspend` handler [sometimes ran only after waking](https://github.com/electron/electron/issues/47739), because the program was already frozen. It was closed for inactivity, with no fix, and one contributor could not reproduce it.
- So Thirl should lock on `suspend`, and again on `resume` if it is not locked yet.

**Switching users.** Windows has separate messages for this, `WTS_CONSOLE_DISCONNECT` and `WTS_REMOTE_DISCONNECT` ([list](https://learn.microsoft.com/en-us/windows/win32/termserv/wm-wtssession-change)). Chromium drops every message except lock and unlock, and Electron's `user-did-resign-active` event is [for macOS only](https://github.com/electron/electron/blob/v45.8.2/docs/api/power-monitor.md). Whether Windows also sends a lock message when users switch, or when Remote Desktop disconnects, was not confirmed. If it does not, the idle time still covers it: the session gets no more input, so Thirl locks after the idle limit.

## Fedora

Since Electron 38, Electron runs as a Wayland program [when `XDG_SESSION_TYPE` is `wayland`](https://github.com/electron/electron/blob/v45.8.2/docs/breaking-changes.md). What follows assumes that.

### Idle time works on both desktops

Chromium tries three sources in turn ([wayland_screen.cc](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/ozone/platform/wayland/host/wayland_screen.cc)):

1. The Wayland protocol `ext-idle-notify-v1`.
2. KDE's older protocol, `org_kde_kwin_idle`.
3. GNOME's D-Bus service, `org.gnome.Mutter.IdleMonitor`.

If none works it returns 0. Its own comment says: "No providers. Return 0 which means the system never gets idle."

- **KDE** uses the first. KWin [offers it](https://invent.kde.org/plasma/kwin/-/blob/v6.8.4/src/wayland_server.cpp), and counts [pointer, keyboard, touch and gesture input for the whole desktop](https://invent.kde.org/plasma/kwin/-/blob/v6.8.4/src/input.cpp).
- **GNOME** uses the third. Mutter 51.2 [lists no idle-notify protocol](https://gitlab.gnome.org/GNOME/mutter/-/blob/51.2/src/wayland/meta-wayland-versions.h), but [runs the D-Bus service](https://gitlab.gnome.org/GNOME/mutter/-/blob/51.2/src/backends/meta-idle-manager.c), which adds up idle time "from all devices".

On both, Chromium asks to be told after 5 seconds without input, and then counts from there ([Wayland](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/ozone/platform/wayland/host/wayland_idle_notify.cc), [GNOME](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/ozone/platform/wayland/host/org_gnome_mutter_idle_monitor.cc)). So:

- The result is 0 for the first 5 seconds, then jumps to about 5.
- Nothing is watched until the first call, which returns 0. Thirl should call it once at the start.
- It uses the clock time, so time asleep counts, and a change of the clock shifts the result.

### A video stops the idle time

This matters most for the plan. Both desktops let a program keep the screen awake, for example while a video plays. Chromium uses the kind of idle watch that respects this:

- The protocol says that while such a request is active, the desktop [must not report idle](https://gitlab.freedesktop.org/wayland/wayland-protocols/-/blob/main/staging/ext-idle-notify/ext-idle-notify-v1.xml). Version 2 adds a request that looks only at input. KWin [supports it](https://invent.kde.org/plasma/kwin/-/blob/v6.8.4/src/wayland/idlenotify_v1.cpp), but Chromium binds version 1.
- On KDE this applies while the [window that asked is visible](https://invent.kde.org/plasma/kwin/-/blob/v6.8.4/src/idle_inhibition.cpp).
- On GNOME it applies to [any request to stop the session going idle](https://gitlab.gnome.org/GNOME/mutter/-/blob/51.2/src/backends/meta-idle-monitor.c).

So if a video is playing when the user walks away, the idle time stays 0 and Thirl does not lock. When the video ends, counting starts from then.

Windows is different: `GetLastInputInfo` looks at input only.

### Older reports

- [#27912](https://github.com/electron/electron/issues/27912): typing did not count as activity on Wayland (Electron 10, Ubuntu). Closed as not planned, because the code belongs to Chromium.
- [#34826](https://github.com/electron/electron/issues/34826): always 0 on Ubuntu 22.04 (Electron 18). The cause was running as an X11 program inside a Wayland session.

Both fit programs that ran through X11 inside Wayland. There, Chromium [asks the X server](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/base/x/x11_idle_query.cc), which does not see all input. The same would happen to Thirl if someone started it with `--ozone-platform=x11`.

### Screen lock: no event, but the state can be read

Electron sends no `lock-screen` event on Linux. The request for it, [#38088](https://github.com/electron/electron/issues/38088), has been open since 2023 with no pull request.

But `getSystemIdleState()` checks for a lock first, and on Linux Chromium follows the desktop's screen saver service over D-Bus ([idle_linux.cc](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/base/idle/idle_linux.cc)):

- **KDE:** the screen locker owns `org.freedesktop.ScreenSaver` and answers [whether the screen is locked](https://invent.kde.org/plasma/kscreenlocker/-/blob/v6.8.4/interface.cpp).
- **GNOME:** that name belongs to a helper that [answers "not supported"](https://gitlab.gnome.org/GNOME/gnome-settings-daemon/-/blob/51.1/plugins/screensaver-proxy/gsd-screensaver-proxy-manager.c). Chromium expects this and moves on to `org.gnome.ScreenSaver`, which [passes on GNOME Shell's state](https://gitlab.gnome.org/GNOME/gnome-shell/-/blob/51.2/js/dbusServices/screensaver/screenSaverService.js). It reports the lock screen being shown, which can come slightly before a password is needed.

**Run here:** Electron 45.8.2 on a virtual display, with a small stand-in for GNOME's service. `getSystemIdleState()` returned `active`, then `locked` within a second of the stand-in reporting a lock, then `idle` after the unlock. This proves the Electron side, not the behaviour of a real GNOME.

Limits:

- The first call only starts the watching, so Thirl must call it repeatedly, about once a second.
- Chromium looks for the service once. If none is there at that moment, it never looks again, and `locked` is never returned.
- **Run here:** with no D-Bus at all, the state was only ever `active` or `idle`. It did not return `unknown`. In this Chromium version, no code path for Windows or Linux returns `unknown`.

### Sleep and wake work

Electron listens to `PrepareForSleep` from systemd-logind, and asks for a short delay so that the `suspend` handler can run first ([power_observer_linux.cc](https://github.com/electron/electron/blob/v45.8.2/shell/browser/lib/power_observer_linux.cc)). One report of [missing events on Ubuntu](https://github.com/electron/electron/issues/42050) was closed because nobody could reproduce it.

Thirl should lock on `suspend`, and not rely on the idle time after waking. GNOME [resets the idle time to 0 on waking](https://gitlab.gnome.org/GNOME/mutter/-/blob/51.2/src/backends/meta-backend.c), so a computer that slept all night can look busy. Any system does the same once the user touches the mouse.

### What systemd-logind would add

These come from each session's object on the system D-Bus ([manual](https://www.freedesktop.org/software/systemd/man/latest/org.freedesktop.login1.html)):

| logind has | What it would add for Thirl |
|---|---|
| `LockedHint`, with a [signal when it changes](https://github.com/systemd/systemd/blob/main/src/login/logind-session-dbus.c) | A lock event with no repeated asking. [GNOME](https://gitlab.gnome.org/GNOME/gnome-shell/-/blob/51.2/js/ui/screenShield.js) and [KDE](https://invent.kde.org/plasma/kscreenlocker/-/blob/v6.8.4/logind.cpp) both set it |
| `Active`, with a signal when it changes | Knowing at once that another user has switched in |
| `Lock` and `Unlock` signals | Little. They are requests to lock, and `LockedHint` is the result |
| `IdleHint` | Nothing dependable. It is only what the desktop chooses to report |
| `PrepareForSleep` | Nothing. Electron uses it already |

It is dependable on Fedora, but Thirl would need a D-Bus library, in the engine or in the main process. **That is a new dependency and is not approved.** The gain is small, because asking `getSystemIdleState()` once a second gives the same lock information.

## How Thirl can tell that the idle time cannot be trusted

Electron does not say. A result of 0 can mean that the user is busy, that a video is playing, that watching has only just started, or that nothing works. Thirl can work it out:

1. **Any result above 0 proves that the source works.** On a working desktop this happens after the first 5-second pause, so usually within the first minute.
2. **Until then, count input to Thirl's own windows instead.** Electron's [`input-event`](https://github.com/electron/electron/blob/v45.8.2/docs/api/web-contents.md) on `webContents` reports it. If Thirl's windows get no input for the whole limit and the idle time has never risen above 0, Thirl locks.
3. **Say so.** While the source is unproven after the limit has passed, the settings page says that Thirl can see only activity in its own windows on this computer.

This fails in the safe direction. The worst case is that Thirl locks while the user works in another program on a computer where the idle time does not work.

It does not cover a video that starts after the source has been proven. Thirl cannot tell that from a busy user with Electron alone.

Screen lock on Linux cannot be checked the same way. If the service is missing, Thirl is not told. Idle time and sleep still lock it.

## What auto-lock can promise

**Windows**

- Locks after the chosen time without input in the user's Windows session, even while a video plays.
- Locks when Windows locks.
- Locks when the computer sleeps, or at the latest on waking. The screen may show briefly on waking.
- After switching users, locks at the latest when the idle time is reached.

**Fedora, GNOME on Wayland**

- Locks after the chosen time without input anywhere on the desktop, **unless a program is keeping the screen awake**.
- Locks within about a second of the screen locking.
- Locks before the computer sleeps.

**Fedora, KDE Plasma on Wayland**

- The same as GNOME.

**Other Linux desktops**

- Best effort. If the idle time does not work, Thirl counts input to its own windows, and says so.

## Recommendation

1. Use Electron's `powerMonitor` only. Add no D-Bus library now.
2. In the main process, about once a second, call `getSystemIdleState()` with the limit in seconds. Lock on `locked` or `idle`. Also listen to `lock-screen`, which is quicker on Windows.
3. Lock on `suspend`, and on `resume` if not locked yet. This is not in the plan today and should be added.
4. Lock when the screen locks on Linux too, not only on Windows.
5. Use the fallback above, so that a broken idle time leads to locking too early, never to not locking at all.
6. Accept that a video holds off the idle lock on Linux, and say so in the setting's help text. The desktop's own idle lock normally waits for the same reason. The Lock button, screen lock and sleep still work.

## Not verified

Only a real computer can confirm these. They belong in the testing before version 1.

**Windows**

- Whether switching users, or disconnecting Remote Desktop, sends a lock message.
- Whether `suspend` runs before sleep on Windows 11 24H2 and later with Electron 45, and how long Thirl's window shows on waking.
- Lock and sleep events in general on a Modern Standby laptop.

**Fedora**

- That the idle time rises on real GNOME and KDE sessions, and resets on input in another program.
- That a playing video holds it at 0, and which programs do this.
- That `getSystemIdleState()` returns `locked` on real GNOME and KDE.
- That the `suspend` handler finishes before the computer sleeps.
- What happens when switching users.
- That the AppImage starts as a Wayland program.
