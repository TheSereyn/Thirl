import { expect, test } from '@playwright/test'
import { enginesOf, isRunning, launchThirl } from './thirl'

test('opens a dark window that reaches the engine, and leaves no engine behind', async () => {
  const app = await launchThirl()
  const window = await app.firstWindow()

  await expect(window.getByRole('status')).toContainText(/Ready\. Engine version \d/)
  await expect(window).toHaveTitle('Thirl')

  const [engine] = enginesOf(app)
  expect(engine).toBeDefined()
  await app.close()
  await expect.poll(() => isRunning(engine!)).toBe(false)
})

test('leaves no engine behind when the interface is killed', async () => {
  const app = await launchThirl()
  const window = await app.firstWindow()
  await expect(window.getByRole('status')).toContainText('Ready')
  const [engine] = enginesOf(app)
  expect(engine).toBeDefined()

  app.process().kill('SIGKILL')

  await expect.poll(() => isRunning(engine!)).toBe(false)
})
