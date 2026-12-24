import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import type { EngineStatus } from '../shared/engineStatus'
import { Engine, type EngineOptions } from './engine'

/** A stand-in engine: a Node program that reacts to the first message it reads. */
function standIn(onMessage: string): Pick<EngineOptions, 'path' | 'args'> {
  const script = `
    const send = (message) => {
      const body = JSON.stringify({ jsonrpc: '2.0', id: 0, ...message })
      process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\\r\\n\\r\\n' + body)
    }
    process.stdin.once('data', () => { ${onMessage} })
    process.stdin.on('end', () => process.exit(0))`
  return { path: process.execPath, args: ['-e', script] }
}

const engines: Engine[] = []
afterEach(async () => {
  await Promise.all(engines.splice(0).map((engine) => engine.stop()))
})

function create(options: Omit<EngineOptions, 'onStatus'>): {
  engine: Engine
  statuses: EngineStatus[]
} {
  const statuses: EngineStatus[] = []
  const engine = new Engine({ ...options, onStatus: (status) => statuses.push(status) })
  engines.push(engine)
  return { engine, statuses }
}

const answer = `send({ result: { protocolVersion: 12, engineVersion: '1.2.3' } })`

test('an engine that answers is running', async () => {
  const { engine, statuses } = create(standIn(answer))
  expect(engine.status).toEqual({ state: 'starting' })

  await engine.start()

  expect(engine.status).toEqual({ state: 'running', version: '1.2.3' })
  expect(statuses).toEqual([{ state: 'running', version: '1.2.3' }])
})

test.each([
  ['refuses the version', `send({ error: { code: 1001, message: 'no' } })`],
  ['does not know the call', `send({ error: { code: -32601, message: 'no' } })`],
  ['answers with another version', `send({ result: { protocolVersion: 13, engineVersion: '9' } })`],
  ['answers with something else', `send({ result: 'hello' })`]
])('an engine that %s does not match', async (_, onMessage) => {
  const { engine } = create(standIn(onMessage))

  await engine.start()

  expect(engine.status).toEqual({ state: 'failed', reason: 'version-mismatch' })
})

test('an engine gets its own variables on top of those of the app', async () => {
  const isRight = "process.env.DOTNET_EnableDiagnostics === '0' && process.env.PATH"
  const { engine } = create({
    ...standIn(`if (${isRight}) ${answer}`),
    env: { DOTNET_EnableDiagnostics: '0' }
  })

  await engine.start()

  expect(engine.status).toEqual({ state: 'running', version: '1.2.3' })
})

test('an engine that is not there is missing', async () => {
  const { engine } = create({ path: '/nowhere/Thirl.Engine' })

  await engine.start()

  expect(engine.status).toEqual({ state: 'failed', reason: 'missing' })
})

test('an engine that stays silent has not answered', async () => {
  const { engine } = create({ ...standIn(''), startTimeout: 300 })

  await engine.start()

  expect(engine.status).toEqual({ state: 'failed', reason: 'no-answer' })
})

test('an engine that exits at once has stopped', async () => {
  const { engine } = create({ path: process.execPath, args: ['-e', 'process.exit(3)'] })

  await engine.start()

  expect(engine.status).toEqual({ state: 'failed', reason: 'stopped' })
})

// It can end before or after the handshake is written, so one try proves little.
test.skipIf(process.platform === 'win32')(
  'an engine that ends first is not a mismatch',
  async () => {
    const tries = Array.from({ length: 30 }, () => create({ path: '/bin/true' }).engine)

    await Promise.all(tries.map((engine) => engine.start()))

    expect(new Set(tries.map((engine) => JSON.stringify(engine.status)))).toEqual(
      new Set([JSON.stringify({ state: 'failed', reason: 'stopped' })])
    )
  }
)

test('an engine that stops by itself is started again, until it keeps stopping', async () => {
  let crashes = 0
  const { engine, statuses } = create({
    ...standIn(`${answer}; setTimeout(() => process.exit(1), 100)`),
    onCrash: () => crashes++
  })

  await engine.start()

  await expect
    .poll(() => engine.status, { timeout: 5_000 })
    .toEqual({ state: 'failed', reason: 'keeps-stopping' })
  const running = { state: 'running', version: '1.2.3' }
  const starting = { state: 'starting' }
  expect(statuses.slice(0, -1)).toEqual([
    ...[running, starting, running, starting, running, starting, running]
  ])
  expect(crashes).toBe(4)
}, 10_000)

test('an engine that does not start again is tried a limited number of times', async () => {
  // It works once, and never again.
  const flag = join(mkdtempSync(join(tmpdir(), 'thirl-')), 'started')
  const once = standIn(`${answer}; setTimeout(() => process.exit(1), 100)`)
  const script = `const fs = require('fs')
    if (fs.existsSync('${flag.replaceAll('\\', '/')}')) process.exit(3)
    fs.writeFileSync('${flag.replaceAll('\\', '/')}', '')
    ${once.args?.[1]}`
  const { engine, statuses } = create({ path: process.execPath, args: ['-e', script] })

  await engine.start()

  await expect
    .poll(() => engine.status, { timeout: 5_000 })
    .toEqual({ state: 'failed', reason: 'keeps-stopping' })
  expect(statuses.filter(({ state }) => state === 'starting')).toHaveLength(3)
}, 10_000)

test('stopping an engine is not reported as a failure', async () => {
  const { engine, statuses } = create(standIn(answer))
  await engine.start()

  await engine.stop()

  expect(statuses).toEqual([{ state: 'running', version: '1.2.3' }])
})

test('an engine that ignores the end of its input is killed', async () => {
  const stubborn = standIn(answer)
  const script = `setInterval(() => {}, 1000);${stubborn.args?.[1]}`.replace(
    'process.exit(0)',
    'undefined'
  )
  const { engine } = create({ path: process.execPath, args: ['-e', script], stopTimeout: 200 })
  await engine.start()

  await engine.stop()
}, 3_000)
