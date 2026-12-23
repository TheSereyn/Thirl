import { once } from 'node:events'
import { connect, createServer, type AddressInfo, type Socket } from 'node:net'

export interface Relay {
  port: number
  /** Cuts every connection, as a network that fails does. New ones pass again. */
  cut: () => void
  stop: () => Promise<void>
}

/** Passes connections on to a port of this computer. */
export async function startRelay(target: number): Promise<Relay> {
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    const onward = connect(target, '127.0.0.1')
    for (const [side, other] of [
      [socket, onward],
      [onward, socket]
    ] as const) {
      sockets.add(side)
      side.on('error', () => {})
      side.on('close', () => {
        sockets.delete(side)
        other.destroy()
      })
      side.pipe(other)
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const cut = (): void => sockets.forEach((socket) => socket.resetAndDestroy())
  return {
    port: (server.address() as AddressInfo).port,
    cut,
    stop: async () => {
      cut()
      server.close()
      await once(server, 'close')
    }
  }
}
