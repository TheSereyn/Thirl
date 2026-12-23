---
name: "electron-security"
description: "Security for an Electron app with a .NET process behind it: context isolation, sandboxing, content security policy, preload API, IPC sender and payload checks, navigation, external links, permissions, fuses, the .NET host's trust boundary, and storing user credentials with the operating system. Use when writing or reviewing main process, preload or IPC code, host message handlers, or anything that stores a secret on the user's machine."
domain: "security"
---

# Electron Security

## Context

An Electron app is a web page next to a process with the user's full rights. If an attacker gets script into the page, for example through content that the app displays, the only things between that script and the user's files are the preload API, the IPC handlers and the .NET host. Design as if the page is already hostile.

This skill follows [Electron's security checklist](https://www.electronjs.org/docs/latest/tutorial/security) and adds the .NET half. For the review method, severity model and finding format, start from `security-review-core`. The C# half also uses `dotnet-security-review` and the skills it names.

### Trust boundaries

| Boundary | Untrusted side | Control |
|----------|----------------|---------|
| Renderer to main process | Every argument, and the frame that sent it | Sender check, payload validation, a small preload API |
| Main process to .NET host | Every message | Typed records that reject missing values, then business validation in C# |
| Outside content to the page | Files, server responses, clipboard, links | Content security policy, React's escaping, link checks |
| Disk and environment to the app | Settings files, command line, environment variables | Validation, fuses, no secrets in plain files |

The user's machine is not a trust boundary the app can defend against its own user. Do not put a secret in the app that the user must not see: they can read everything the app ships.

## Renderer and preload

### Window settings

```ts
// ❌ Wrong: the page can use Node, so any script injection becomes full control of the user's account
webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false }

// ✅ Right: set the preload script and the sandbox, and leave the other defaults alone
webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true }
```

Context isolation, the sandbox and no Node integration are Electron's defaults. The app generator turns the sandbox off, so set it explicitly. Never set `webSecurity: false`, `allowRunningInsecureContent`, `experimentalFeatures` or `enableBlinkFeatures`, and do not use `<webview>`.

[window.md](window.md) has window code with these settings, an `app://` protocol, permission handlers and navigation limits. Use it for every window.

### Preload API

```ts
// ❌ Wrong: the page can send any message, including ones meant for other parts of the app
contextBridge.exposeInMainWorld('api', { invoke: ipcRenderer.invoke })
contextBridge.exposeInMainWorld('electron', electronAPI) // from @electron-toolkit/preload

// ❌ Wrong: hands the page Electron's event object
onProgress: (callback) => ipcRenderer.on('job:progress', callback)

// ✅ Right: one function for each action, and only the data crosses
contextBridge.exposeInMainWorld('api', {
  orders: {
    open: (id: number): Promise<Result<Order>> => ipcRenderer.invoke('orders:open', id)
  },
  onProgress: (callback: (percent: number) => void): (() => void) => {
    const listener = (_event: unknown, percent: number): void => callback(percent)
    ipcRenderer.on('job:progress', listener)
    return () => ipcRenderer.off('job:progress', listener)
  }
})
```

Do not offer general functions such as "read this file" or "run this command". Offer the action the user takes, and let the main process or the host choose the path. For a file the user picks, open the dialog in the main process.

### Content security policy

Set it in `src/renderer/index.html`. Scripts come from the app only, never `'unsafe-inline'` or `'unsafe-eval'`:

```html
<meta http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'" />
```

`'unsafe-inline'` for styles is there for Vite's development server. Most packaged apps can do without it (see `react.md` in `css-design-system`), but Thirl keeps it, because xterm.js writes its own `<style>` elements. The owner accepted this: do not report it as a finding. Do not add web addresses: data from a server comes through the host.

Never pass content the app did not create to `dangerouslySetInnerHTML`. If the app must show such HTML, sanitise it first with a maintained library.

## IPC and navigation

Every handler checks the sender, then the payload. TypeScript types do not exist at run time:

```ts
// ❌ Wrong: any frame can call it, and `path` can be anything
ipcMain.handle('files:open', (_event, path: string) => shell.openPath(path))

// ✅ Right
ipcMain.handle('orders:open', (event, id: unknown) => {
  assertTrustedSender(event) // compares event.senderFrame.origin with the app's own
  if (!Number.isSafeInteger(id)) throw new Error('Invalid order id')
  // parseOrder keeps the known properties; toResult replaces an error's message with a code
  return toResult(async () => parseOrder(await host.connection.sendRequest('orders/open', { id })))
})
```

- Compare the frame's **origin**, not its URL, and not with `startsWith`. `senderFrame` can be null when the frame has gone: treat that as untrusted.
- `shell.openExternal` and `shell.openPath` can start programs. Pass `openExternal` only a parsed URL with an allowed scheme. Do not call `openPath` with anything that came from the page.
- Block navigation and new windows, as [window.md](window.md) does.
- Return only what the interface needs. Do not send error messages, stack traces, file paths or unparsed host responses to the page. `connection.md` in `electron-dotnet` has `parseOrder` and `toResult`.

## The .NET process

**Messages are untrusted input.** They come from the interface, so the host validates each one as an API validates a request:

- Bind to specific records, with `RespectNullableAnnotations` and `RespectRequiredConstructorParameters` on. No `object`, `JsonElement` or polymorphic parameters.
- Check ranges, lengths and allowed values in C#, even where the interface has checked them.
- For a file path, resolve it with `Path.GetFullPath` and confirm that it is inside the expected folder.
- Give every message that starts work a limit: on size, on the number running at once, or on time.

**Start it without a shell:**

```ts
// ❌ Wrong: a value with a quote or & in it runs another command
exec(`"${hostPath()}" --profile ${profile}`)

// ✅ Right: a fixed path, an argument array, no shell
spawn(hostPath(), ['--profile', profile], { stdio: 'pipe', shell: false, windowsHide: true })
```

- The path comes from the app's own resources folder. Never take it from a setting, an environment variable or `PATH`.
- Secrets never go in arguments or environment variables, which other programs of the same user can read. Send them as a message over stdin.
- The host opens no network port. If a project decides that it must, the port listens on the loopback address only and requires a random token per start, because every program and web page on the machine can try to connect.
- Programs that the host starts follow the same rules, with `ProcessStartInfo.ArgumentList`.

## User credentials

Keep credentials out of the renderer. It can ask whether the user is signed in, and it can start a sign-in. It never receives a token or a stored password. A password the user types passes through once, and is not kept in component state after it is sent.

Store secrets with the operating system through Electron's [`safeStorage`](https://www.electronjs.org/docs/latest/api/safe-storage), in the main process. It encrypts a value with a key that the operating system keeps, and the app saves the encrypted bytes in its `userData` folder. Pass the value to the host in a message when it needs it. Use the asynchronous methods, because the synchronous ones are deprecated.

What this protects depends on the system:

| System | Key kept by | Protects against |
|--------|-------------|------------------|
| Windows | DPAPI | Other users of the machine. Not other programs of the same user |
| Linux with a secret store (GNOME Keyring, KWallet) | The secret store | Reading the files alone. Usually not other programs of the same user while the store is unlocked |
| Linux without one | **Nothing. The key is a fixed value in Chromium's source code** | **Nothing** |

**The app must detect the last case.** `isAsyncEncryptionAvailable()` does not: in tests with Electron 44 on a machine with no secret store, it returned `true`, and encryption worked, with the fixed key. Check the backend as well:

```ts
import { safeStorage } from 'electron'

/** False on Linux when there is no secret store, because the key would be public. */
export async function canStoreSecrets(): Promise<boolean> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return false
  if (process.platform !== 'linux') return true
  const backend = safeStorage.getSelectedStorageBackend()
  return backend !== 'basic_text' && backend !== 'unknown'
}
```

Call it after the app is ready. When it returns false, do not save the secret. Tell the user why, keep the secret in memory for this run only, and ask again next time. Never call `setUsePlainTextEncryption(true)`.

Electron chooses the backend from the desktop environment's name, so the check can also be false on an unusual desktop that does have a secret store. That is the safe way to be wrong. The user can start the app with `--password-store=gnome-libsecret`.

## Packaged app

- **Fuses** switch off Electron features that let another program run code inside the app. Set them in the packaging configuration, and check the result with `npx @electron/fuses read --app <executable>`:

  | Fuse (electron-builder name) | Value | Why |
  |------|-------|-----|
  | `runAsNode` | `false` | Otherwise `ELECTRON_RUN_AS_NODE` turns the signed app into a general Node program |
  | `enableNodeOptionsEnvironmentVariable` | `false` | Otherwise `NODE_OPTIONS` can load code |
  | `enableNodeCliInspectArguments` | `false` | Otherwise `--inspect` opens a debugger |
  | `onlyLoadAppFromAsar` | `true` | Loads the app's code only from its archive |
  | `enableEmbeddedAsarIntegrityValidation` | `true` | Checks that archive, on Windows and macOS. No effect on Linux |
  | `enableCookieEncryption` | `true` | Encrypts cookies on disk. It cannot be turned off again without losing them |
  | `grantFileProtocolExtraPrivileges` | `false` | The app uses `app://`, so `file://` needs no extra rights |

  Playwright needs the debugger that `enableNodeCliInspectArguments: false` removes, so it cannot drive the release build. Run the Playwright tests on a build with that fuse left on (see `desktop-packaging`), and start the release build by hand.
- **Never ship `--no-sandbox`** or set `ELECTRON_DISABLE_SANDBOX` in a start script, desktop file or package. To find out whether a package runs without the sandbox, check `app.commandLine.hasSwitch('no-sandbox')` and log a warning.
- **Updates** run with the user's rights. They must come over HTTPS from a place that only the project can publish to, and be signed where the platform supports it.
- **Stay on a supported Electron version.** Each one bundles its own Chromium, so an old Electron has publicly known browser vulnerabilities.

## Review checklist

Use it with the PR checklist in `security-review-core`:

- [ ] Every window uses the shared window code. `sandbox: true`, with no `nodeIntegration`, `contextIsolation: false`, `webSecurity: false` or `<webview>`
- [ ] The preload API has one function for each action. No `ipcRenderer`, event object or general "send" function reaches the page
- [ ] The content security policy has no `'unsafe-eval'`, no `'unsafe-inline'` for scripts and no web addresses
- [ ] Every `ipcMain` handler checks the sender's origin and validates every argument
- [ ] `openExternal` gets only allowed schemes, and nothing from the page reaches `openPath`
- [ ] Navigation, new windows and permission requests are denied unless listed
- [ ] The host validates every message and limits the work it can start
- [ ] The host starts with an argument array, `shell: false` and a fixed path, with no secrets in arguments or the environment
- [ ] The app opens no network port, or the port is loopback only and requires a token
- [ ] No secret reaches the renderer, a log, or a plain file. Secrets are not saved when Linux has no secret store
- [ ] Release builds set the fuses, and nothing turns Chromium's sandbox off
- [ ] Electron is on a supported version, and `npm audit` and the .NET package check were run

### Findings

Report each problem in the format from `security-review-core`, with every field:

```
### Preload script exposes ipcRenderer.invoke to the page

- **Severity:** High
- **Confidence:** High
- **Category:** Implementation flaw
- **Affected files/components:** `src/desktop/src/preload/index.ts`
- **Why it matters:** Any script that runs in the page can call every IPC handler with any arguments, including handlers that no screen uses. One script injection then reaches the user's files through the .NET process.
- **CWE / OWASP:** CWE-749 (Exposed Dangerous Method or Function)
- **Recommended fix:** Expose one function for each action, with a fixed channel name, and check the sender and arguments in each handler.
- **Re-review required:** Yes
```

| Finding | Usual severity | Remediation |
|---------|----------------|-------------|
| `nodeIntegration: true` or `contextIsolation: false` | Critical | Remove the setting, and move the code that needed it behind the preload API |
| General IPC access in the preload script | High | One function for each action |
| `openExternal` or `openPath` with a value from the page | High | Parse it and allow only listed schemes; choose paths in the main process |
| Host started through a shell with a built string | High | `spawn` with an argument array and `shell: false` |
| Secret saved with the fixed Linux key | High | Check the backend before saving |
| `sandbox: false`, or a package that starts with `--no-sandbox` | High | Turn it on, and move Node code out of the preload script |
| IPC handler without a sender check or validation | Medium, or High when it reaches files or processes | `assertTrustedSender`, then validate each argument |
| No permission handler | Medium | Deny by default |
| Page loaded from `file://` | Medium | Serve it from `app://` |
| Fuses not set in a release build | Low | Set them in the packaging configuration |

## References

- [Electron: Security](https://www.electronjs.org/docs/latest/tutorial/security)
- [Electron: Context isolation](https://www.electronjs.org/docs/latest/tutorial/context-isolation)
- [Electron: Process sandboxing](https://www.electronjs.org/docs/latest/tutorial/sandbox)
- [Electron: `safeStorage`](https://www.electronjs.org/docs/latest/api/safe-storage)
- [Electron: Fuses](https://www.electronjs.org/docs/latest/tutorial/fuses)
