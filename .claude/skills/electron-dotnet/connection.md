# The connection, in code

A working starting point for the `electron-dotnet` skill: every file that connects the two halves, with one example message, `orders/open`. Rename it to the project's first message. `window.ts` comes from the `electron-security` skill.

## .NET host

Contracts, in `src/{{NAMESPACE}}.Contracts`:

```csharp
namespace {{NAMESPACE}}.Contracts;

public sealed record HelloRequest(int ProtocolVersion);

public sealed record HelloResponse(int ProtocolVersion, string HostVersion);

public sealed record OpenOrderRequest(int Id);

public sealed record Order(int Id, string Name);

public static class Protocol
{
    /// <summary>Raise this with every breaking change to a message.</summary>
    public const int Version = 1;

    /// <summary>The error code when the two halves have different versions.</summary>
    public const int VersionMismatch = 1001;
}
```

`Program.cs`:

```csharp
using {{NAMESPACE}}.Host;

// stdout carries the messages, so take it first and send any stray console output to stderr.
await using var input = Console.OpenStandardInput();
await using var output = Console.OpenStandardOutput();
Console.SetOut(Console.Error);

using var rpc = HostConnection.Create(output, input, new HostApi());
rpc.StartListening();

// Completes when the app closes stdin, so the host never outlives it.
await rpc.Completion;
```

`HostConnection.cs`:

```csharp
using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using StreamJsonRpc;

namespace {{NAMESPACE}}.Host;

internal static class HostConnection
{
    private static readonly JsonSerializerOptions _json = new(JsonSerializerDefaults.Web)
    {
        // Reject a message with a missing or null value, instead of filling in a default.
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
    };

    [SuppressMessage("Reliability", "CA2000", Justification = "JsonRpc disposes the handler and its formatter.")]
    public static JsonRpc Create(Stream output, Stream input, HostApi api)
    {
        var formatter = new SystemTextJsonFormatter { JsonSerializerOptions = _json };
        return new JsonRpc(new HeaderDelimitedMessageHandler(output, input, formatter), api);
    }
}
```

`HostApi.cs`:

```csharp
using {{NAMESPACE}}.Contracts;
using StreamJsonRpc;

namespace {{NAMESPACE}}.Host;

internal sealed class HostApi
{
    [JsonRpcMethod("host/hello", UseSingleObjectParameterDeserialization = true)]
    public static HelloResponse Hello(HelloRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (request.ProtocolVersion != Protocol.Version)
        {
            throw new LocalRpcException($"Expected protocol version {Protocol.Version}.") { ErrorCode = Protocol.VersionMismatch };
        }

        var version = typeof(HostApi).Assembly.GetName().Version?.ToString() ?? "unknown";
        return new HelloResponse(Protocol.Version, version);
    }

    [JsonRpcMethod("orders/open", UseSingleObjectParameterDeserialization = true)]
    public static Order OpenOrder(OpenOrderRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(request.Id);

        // Call the feature here. The rules stay in the feature project.
        return new Order(request.Id, $"Order {request.Id}");
    }
}
```

`JsonRpcMethod` methods must be public, even on an internal class. A larger host composes its features with dependency injection and passes `HostApi` its dependencies. If `HostApi` starts work that outlives a call, make it disposable and dispose it after `rpc.Completion`, so that the work stops with the app.

If the host uses `Microsoft.Extensions.Logging`, send every console log to stderr: `AddConsole(options => options.LogToStandardErrorThreshold = LogLevel.Trace)`.

## Messages in TypeScript

`src/desktop/src/shared/messages.ts` has the types that the main process, the preload script and the renderer share. What arrives from another process is `unknown` until it is checked:

```ts
export interface Order {
  id: number
  name: string
}

/** What an IPC handler returns, because an error's code does not survive `ipcMain.handle`. */
export type Result<T> = { ok: true; value: T } | { ok: false; code: number }

export function parseOrder(value: unknown): Order {
  if (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    'name' in value &&
    typeof value.id === 'number' &&
    typeof value.name === 'string'
  ) {
    return { id: value.id, name: value.name }
  }
  throw new Error('Unexpected order from the host')
}
```

`src/desktop/src/shared/messages.test.ts` is the app's first test:

```ts
import { expect, test } from 'vitest'
import { parseOrder } from './messages'

test('parseOrder keeps the known properties of a valid order', () => {
  expect(parseOrder({ id: 7, name: 'Paper', secret: 'x' })).toEqual({ id: 7, name: 'Paper' })
})

test.each([null, 'text', {}, { id: '7', name: 'Paper' }])('parseOrder rejects %j', (value) => {
  expect(() => parseOrder(value)).toThrow()
})
```

When there are many messages, a schema library saves writing these checks by hand. It is a new dependency, so ask first.

## Main process

`src/desktop/src/main/host.ts` starts, stops and restarts the host. It does not import `electron`, so Vitest can test it with a stand-in program.

```ts
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import {
  createMessageConnection,
  RequestType,
  StreamMessageReader,
  StreamMessageWriter,
  type MessageConnection
} from 'vscode-jsonrpc/node'

const PROTOCOL_VERSION = 1
const START_TIMEOUT = 10_000
const STOP_TIMEOUT = 3_000
const MAX_RESTARTS_PER_MINUTE = 3

const hello = new RequestType<
  { protocolVersion: number },
  { protocolVersion: number; hostVersion: string },
  void
>('host/hello')

export type HostState = 'running' | 'restarting' | 'failed'

/** Starts the .NET process, keeps it running, and stops it. */
export class Host {
  readonly #path: string
  readonly #onState: (state: HostState) => void
  #child?: ChildProcessWithoutNullStreams
  #connection?: MessageConnection
  #stopping = false
  #restarts: number[] = []

  constructor(path: string, onState: (state: HostState) => void) {
    this.#path = path
    this.#onState = onState
  }

  /** The connection to the running host. Read it for each call, because a restart replaces it. */
  get connection(): MessageConnection {
    if (!this.#connection) throw new Error('The .NET host is not running')
    return this.#connection
  }

  async start(): Promise<void> {
    const child = spawn(this.#path, [], { stdio: 'pipe', shell: false, windowsHide: true })
    const connection = createMessageConnection(
      new StreamMessageReader(child.stdout),
      new StreamMessageWriter(child.stdin)
    )
    connection.onError(([error]) => console.error('Host connection error', error))
    child.stderr.on('data', (chunk: Buffer) => process.stderr.write(chunk))

    let timer: NodeJS.Timeout | undefined
    const failed = new Promise<never>((_, reject) => {
      child.once('error', reject)
      child.once('exit', (code) => reject(new Error(`The .NET host exited with code ${code}`)))
      timer = setTimeout(() => reject(new Error('The .NET host did not answer')), START_TIMEOUT)
    })
    connection.listen()
    this.#child = child

    try {
      await Promise.race([
        connection.sendRequest(hello, { protocolVersion: PROTOCOL_VERSION }),
        failed
      ])
    } catch (error) {
      connection.dispose()
      child.kill()
      throw error
    } finally {
      clearTimeout(timer)
    }

    // Ready. From here on, an exit nobody asked for is a crash.
    this.#connection = connection
    this.#onState('running')
    child.once('exit', () => {
      connection.dispose() // rejects the calls still waiting for an answer
      this.#connection = undefined
      if (!this.#stopping) this.#restart()
    })
  }

  /** Closes stdin, which ends the host, and kills it if it does not exit in time. */
  async stop(): Promise<void> {
    this.#stopping = true
    const child = this.#child
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
    child.stdin.end()
    const timer = setTimeout(() => child.kill(), STOP_TIMEOUT)
    await exited
    clearTimeout(timer)
  }

  #restart(): void {
    const now = Date.now()
    this.#restarts = [...this.#restarts.filter((time) => now - time < 60_000), now]
    if (this.#restarts.length > MAX_RESTARTS_PER_MINUTE) {
      this.#onState('failed')
      return
    }
    this.#onState('restarting')
    this.start().catch((error) => {
      console.error('The .NET host did not restart', error)
      if (!this.#stopping) this.#restart()
    })
  }
}
```

`src/desktop/src/main/index.ts` puts the parts together. In a packaged app the host is in the app's resources folder, where the packaging configuration puts it (see `desktop-packaging`).

```ts
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { join } from 'node:path'
import { ResponseError } from 'vscode-jsonrpc/node'
import { parseOrder, type Result } from '../shared/messages'
import { Host } from './host'
import { assertTrustedSender, createWindow, secureSession } from './window'

const HOST_UNAVAILABLE = -1

function hostPath(): string {
  const name = process.platform === 'win32' ? '{{NAMESPACE}}.Host.exe' : '{{NAMESPACE}}.Host'
  return app.isPackaged
    ? join(process.resourcesPath, 'host', name)
    : join(app.getAppPath(), '../{{NAMESPACE}}.Host/bin/Debug/net11.0', name)
}

const host = new Host(hostPath(), (state) => {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send('host:state', state)
})

/** The page gets a code, never the message of an error, which can hold paths or data. */
async function toResult<T>(call: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await call() }
  } catch (error) {
    console.error(error)
    return { ok: false, code: error instanceof ResponseError ? error.code : HOST_UNAVAILABLE }
  }
}

async function start(): Promise<void> {
  secureSession()
  ipcMain.handle('orders:open', (event, id: unknown) => {
    assertTrustedSender(event)
    if (!Number.isSafeInteger(id)) throw new Error('Invalid order id')
    return toResult(async () =>
      parseOrder(await host.connection.sendRequest('orders/open', { id }))
    )
  })

  await host.start()
  createWindow()
}

app
  .whenReady()
  .then(start)
  .catch((error) => {
    console.error(error)
    dialog.showErrorBox('The app could not start', 'Its background process did not start.')
    app.quit()
  })

app.on('window-all-closed', () => app.quit())

// Give the host time to finish before the app exits.
let stopped = false
app.on('before-quit', (event) => {
  if (stopped) return
  event.preventDefault()
  void host.stop().finally(() => {
    stopped = true
    app.quit()
  })
})
```

## Preload

`src/desktop/src/preload/index.ts` has one function for each thing the interface can ask for:

```ts
import { contextBridge, ipcRenderer } from 'electron'
import type { HostState } from '../main/host'
import type { Order, Result } from '../shared/messages'

const api = {
  orders: {
    open: (id: number): Promise<Result<Order>> => ipcRenderer.invoke('orders:open', id)
  },
  /** Tells the page when the .NET process restarts or fails. Returns a function that stops it. */
  onHostState: (callback: (state: HostState) => void): (() => void) => {
    const listener = (_event: unknown, state: HostState): void => callback(state)
    ipcRenderer.on('host:state', listener)
    return () => ipcRenderer.off('host:state', listener)
  }
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
```

`src/desktop/src/preload/index.d.ts` tells the renderer about it:

```ts
import type { Api } from './index'

declare global {
  interface Window {
    api: Api
  }
}
```

## Renderer

A component shows all three states of a call, and what the host is doing. This one replaces the demo in `src/desktop/src/renderer/src/App.tsx`, to prove that the connection works:

```tsx
import { useEffect, useState } from 'react'

function App(): React.JSX.Element {
  const [message, setMessage] = useState('Loading…')

  useEffect(() => {
    const load = (): void => {
      window.api.orders
        .open(7)
        .then((result) => setMessage(result.ok ? result.value.name : `Failed (${result.code})`))
        .catch(() => setMessage('Failed'))
    }
    load()
    return window.api.onHostState((state) => {
      if (state === 'running') load()
      else setMessage(`The background process is ${state}`)
    })
  }, [])

  return <p>{message}</p>
}

export default App
```
