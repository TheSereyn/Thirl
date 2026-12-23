import { once } from 'node:events'
import { createServer, type AddressInfo, type Socket } from 'node:net'

const [iac, will, wants, dont] = [255, 251, 253, 254]
const [sb, se, interrupt] = [250, 240, 243]
const [echo, goAhead, windowSize] = [1, 3, 31]

export interface TelnetServer {
  address: string
  stop: () => Promise<void>
}

/** A host that echoes, as a login shell or a console server does, answers each line in capitals, and says the size of the window. */
export async function startTelnetServer(): Promise<TelnetServer> {
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => {})
    serve(socket)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    address: `127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: async () => {
      sockets.forEach((socket) => socket.destroy())
      server.close()
      await once(server, 'close')
    }
  }
}

function serve(socket: Socket): void {
  let line = ''
  /** A size that came while the user typed. It would end up in the middle of a word. */
  let size = ''
  /** What arrived and does not make a whole command yet. */
  let rest = Buffer.alloc(0)
  const say = (text: string): void => void socket.write(text)

  // Offers to echo and to suppress go-ahead, and asks for the size of the window.
  socket.write(Buffer.from([iac, will, echo, iac, will, goAhead, iac, wants, windowSize]))
  say('Switch>')
  socket.on('data', (data) => {
    rest = Buffer.concat([rest, data])
    while (rest.length > 0) {
      const length = lengthOf(rest)
      if (length > rest.length) return
      const part = rest.subarray(0, length)
      rest = rest.subarray(length)
      if (part[0] === iac && part[1] === sb && part[2] === windowSize) {
        size = `[${part.readUInt16BE(3)}x${part.readUInt16BE(5)}]`
      } else if (part[0] === iac && part[1] === interrupt) {
        say('[break]')
      } else if (part[0] === 13) {
        say(`\r\n${line.toUpperCase()}\r\nSwitch>`)
        line = ''
      } else if (part[0] !== iac && part[0] !== 0) {
        line += part.toString('latin1')
        socket.write(part)
      }
      if (!line && size) {
        say(size)
        size = ''
      }
    }
  })
}

/** How long the character or the command at the start is. One byte more than there is, when that is not clear yet. */
function lengthOf(data: Buffer): number {
  if (data[0] !== iac) return 1
  if (data[1] === sb) {
    const end = data.indexOf(Buffer.from([iac, se]))
    return end < 0 ? data.length + 1 : end + 2
  }
  return data[1] !== undefined && data[1] >= will && data[1] <= dont ? 3 : 2
}
