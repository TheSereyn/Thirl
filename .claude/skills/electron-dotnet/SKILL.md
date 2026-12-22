---
name: "electron-dotnet"
description: "Creating the Electron, React and TypeScript app and the .NET host, and connecting them with JSON-RPC over stdin and stdout: create commands, what to change in the generated app, process start, stop and restart, version handshake, cancellation, errors, back-pressure and tests. Use when creating either project, adding a message between the interface and .NET, or debugging the connection."
---

# Electron and .NET

The interface is an Electron app in `src/desktop`. The business logic runs in a .NET process, the **host**, which Electron starts and stops. They exchange JSON-RPC messages over the host's stdin and stdout, so the app opens no network port.

That transport is the default. Another one (a named pipe, a local socket, an HTTP port) is an ask-first decision, because it adds something other programs on the machine can reach.

The full code for both ends of the connection is in [connection.md](connection.md).

## Create the projects

Use the current create commands, so the project starts on current versions. Check them against [electron-vite's guide](https://electron-vite.org/guide/) if they fail.

### The Electron app

Run this **from inside `src/`**. The command does not accept a path as the name, and does not create parent folders:

```bash
mkdir -p src && cd src
npm create @quick-start/electron@latest desktop -- --template react-ts --skip
cd desktop && npm install
```

`--skip` answers the command's questions with its defaults. It also **empties an existing `desktop` folder without asking**, so check that there is none.

### The .NET projects

From the repository root:

```bash
dotnet new console -n {{NAMESPACE}}.Host -o src/{{NAMESPACE}}.Host
dotnet new classlib -n {{NAMESPACE}}.Contracts -o src/{{NAMESPACE}}.Contracts
dotnet add src/{{NAMESPACE}}.Host reference src/{{NAMESPACE}}.Contracts
dotnet add src/{{NAMESPACE}}.Host package StreamJsonRpc
dotnet sln add --include-references false src/{{NAMESPACE}}.Host src/{{NAMESPACE}}.Contracts
```

Without `--include-references false`, `dotnet sln add` also adds the projects that a project references, and fails when one is already in the solution. Use it for test projects too.

`StreamJsonRpc` and `vscode-jsonrpc` below are the two dependencies this approach needs. Confirm them with the user once, as for any new dependency.

## Change the generated app

The generated app is a demo. Make these changes before building on it, in one commit:

1. **Turn the renderer sandbox on and lock the window down.** The generated `createWindow` sets `sandbox: false`, opens any link and loads the page from `file://`. Replace it with the window code from the `electron-security` skill, which sets `sandbox: true`.
2. **Replace the preload script.** It uses `@electron-toolkit/preload`, which a sandboxed preload cannot load, and which hands the page Electron's whole message API. Expose the app's own functions instead (see [connection.md](connection.md)), then run `npm uninstall @electron-toolkit/preload`.
3. **Update what used it.** `App.tsx` and `components/Versions.tsx` call `window.electron`. Replace the first with the component in [connection.md](connection.md), delete the second, and declare `window.api` in `src/preload/index.d.ts`.
4. **Set the app ID.** Use the one in the Project profile for `setAppUserModelId` in `src/main/index.ts` and `appId` in `electron-builder.yml`.
5. **Remove macOS code**, unless macOS becomes a target.
6. **Add tests:** `npm install -D vitest`, and a `test` script: `npm pkg set scripts.test="vitest run src"`. The script fails while there are no tests. [connection.md](connection.md) has the first one.
7. **Add the message library:** `npm install vscode-jsonrpc`.

Then add the app to `.github/dependabot.yml` (or `dependabot.yml.template`), next to the entry for `/.devcontainer`:

```yaml
  # The Electron app
  - package-ecosystem: "npm"
    directory: "/src/desktop"
    schedule:
      interval: "weekly"
      day: "monday"
    commit-message:
      prefix: "chore(deps)"
    groups:
      desktop:
        update-types: ["minor", "patch"]
```

Each Electron major is supported for a limited time ([release schedule](https://releases.electronjs.org/schedule)), and a new major brings a new Chromium. Take Electron updates promptly.

Run `npm run format`, and commit `package-lock.json`. Done when `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` pass, and the window opens.

## Run it

```bash
dotnet build                  # the app starts the host from its build output
cd src/desktop && npm run dev
```

In the dev container there is no display, and the container runtime blocks the namespaces that Chromium's own sandbox needs:

```bash
ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a npm run dev
```

Use `ELECTRON_DISABLE_SANDBOX` only inside the container. Never put it, or `--no-sandbox`, in a script that also runs elsewhere. It turns off Chromium's process sandbox. The `sandbox: true` limits on the preload script still apply, so the app behaves the same.

## How the connection works

| Concern | Rule |
|---------|------|
| **Framing** | StreamJsonRpc's [default handler](https://microsoft.github.io/vs-streamjsonrpc/docs/extensibility.html) uses the `Content-Length` header format that `vscode-jsonrpc` reads. Use `SystemTextJsonFormatter` with the web defaults, so property names are camel case |
| **stdout** | Carries messages only. The host redirects `Console.Out` to stderr first, so a stray `Console.WriteLine` cannot corrupt the stream |
| **Start** | `spawn` with an argument array and `shell: false`. The first call is the handshake, with a timeout. Start the host before the first window |
| **Version handshake** | Both halves hold a protocol version. The host refuses a different one. Raise it with every breaking change to a message. It catches a stale build in development and a broken install |
| **Stop** | Electron closes the host's stdin. The host sees the end of the stream and exits. Kill it only if it has not exited after a few seconds. If Electron crashes, the stream closes too, so no host is left behind |
| **Restart** | After a crash, start the host again, a limited number of times per minute. Calls that were waiting fail, and the host's memory is gone: `Host` reports each change of state, so the interface can say so and let the user retry. Do not repeat a call automatically unless running it twice is harmless |
| **Cancellation** | Pass a `CancellationToken` from `vscode-jsonrpc` as the last argument of `sendRequest`. It arrives as the `CancellationToken` parameter in C#, and the call fails with code `-32800` |
| **Errors** | Throw `LocalRpcException` with an `ErrorCode` for a failure the interface handles. Any other exception reaches the main process with its message, so do not put secrets in exception messages |
| **Heavy output** | Let the interface ask for the next batch, so a slow interface slows the producer. See below |

### Errors on the way to the renderer

`ipcMain.handle` passes only an error's message to the renderer, and drops its code. So a handler catches the error, logs it, and returns a `Result` with the code (`toResult` in [connection.md](connection.md)). The interface turns the code into words for the user.
### Heavy output

Do not send a notification for each line of a log or each row of a large result. Nothing slows the sender down, so messages pile up in memory and the window stops responding. Let the host write to a bounded channel, and let the interface ask for batches:

```csharp
private readonly Channel<string> _output = Channel.CreateBounded<string>(1024);

[JsonRpcMethod("job/readOutput")]
public async Task<OutputBatch> ReadOutputAsync(CancellationToken cancellationToken)
{
    if (!await _output.Reader.WaitToReadAsync(cancellationToken))
    {
        return new OutputBatch([], Completed: true);
    }

    List<string> lines = [];
    while (lines.Count < 256 && _output.Reader.TryRead(out var line))
    {
        lines.Add(line);
    }

    return new OutputBatch(lines, Completed: false);
}
```

The producer awaits `_output.Writer.WriteAsync`, which waits while the channel is full. Notifications suit small, occasional events, such as progress a few times a second.

## Add a message

1. Add the request and response records to `{{NAMESPACE}}.Contracts`.
2. Add a method with `[JsonRpcMethod("feature/action", UseSingleObjectParameterDeserialization = true)]` to the host. It validates the request and calls the feature. The rules stay in the feature project.
3. Add its type and a parser to `src/shared/messages.ts`, then the call in the main process, behind an `ipcMain.handle` that checks the sender, validates what the renderer sent, and parses what the host returned.
4. Add one function to the preload API.
5. Test the feature in C#, and the interface against a fake `window.api`.

Raise the protocol version if an existing message changed.

## Test both halves

| What | How |
|------|-----|
| Business rules | TUnit tests on the feature projects. Most tests belong here |
| Host messages | TUnit, with both ends of the connection in one test: `FullDuplexStream.CreatePair()` from `Nerdbank.Streams`, which comes with StreamJsonRpc, gives two connected streams |
| Main process and React logic | Vitest. Keep the logic in functions that do not import `electron` |
| The whole app | A few Playwright tests that start the app |

Playwright's [Electron support](https://playwright.dev/docs/api/class-electron) is **experimental**, so its API can change between versions. It drives the real window:

```bash
npm install -D @playwright/test
```

```ts
// e2e/app.spec.ts
import { _electron as electron, expect, test } from '@playwright/test'

test('opens a window and reaches the .NET process', async () => {
  const app = await electron.launch({
    args: ['.'],
    // Playwright turns Chromium's sandbox off by default. Users run with it on.
    chromiumSandbox: process.env['ELECTRON_DISABLE_SANDBOX'] !== '1'
  })
  const window = await app.firstWindow()
  // Use the window as a user would, on something that needs the host.
  await expect(window.getByText('Order 7')).toBeVisible()
  await app.close()
})
```

```bash
dotnet build && npm run build
npx playwright test e2e                                               # with a display
ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a npx playwright test e2e        # in the dev container
```

To test a packaged app, pass its path as `executablePath` instead of `args`.

Also test by hand, once per change to the process code: end the host process while the app runs, and check that the interface says so and recovers.

## Common problems

| Symptom | Cause |
|---------|-------|
| The handshake times out | Something wrote to stdout before the messages, or the two halves use different framing |
| `spawn ... ENOENT` in development | The host has not been built. Run `dotnet build` |
| `module not found` from the preload script, or `window.api` is undefined | The sandboxed preload imports an npm package. It may import only `electron` |
| `The SUID sandbox helper binary was found, but is not configured correctly` | Chromium's sandbox cannot start here. In the dev container, set `ELECTRON_DISABLE_SANDBOX=1`. Elsewhere, fix the cause |
| Properties are missing in C# or TypeScript | The formatter does not use the web defaults |
