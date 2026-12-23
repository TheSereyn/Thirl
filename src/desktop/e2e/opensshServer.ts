import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

export interface OpenSshServer {
  address: string
  password: string
  /** Stops the server, and removes its account. */
  stop: () => Promise<void>
}

/** Starts a real OpenSSH server. The arguments are those of tests/openssh-server/run.sh. */
export async function startOpenSshServer(...args: string[]): Promise<OpenSshServer> {
  const script = join(__dirname, '../../../tests/openssh-server/run.sh')
  const server = spawn('sudo', ['-n', 'bash', script, ...args], {
    stdio: ['pipe', 'pipe', 'ignore']
  })
  const [line] = (await once(createInterface(server.stdout), 'line')) as [string]
  const [ready, port, user, password] = line.split(' ')
  if (ready !== 'ready' || !password) throw new Error(`The OpenSSH server did not start: ${line}`)
  return {
    address: `${user}@127.0.0.1:${port}`,
    password,
    stop: async () => {
      server.stdin.end()
      if (server.exitCode === null) await once(server, 'exit')
    }
  }
}
