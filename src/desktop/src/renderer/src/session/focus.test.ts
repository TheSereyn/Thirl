import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  change,
  connect,
  hostKey,
  keyExchange,
  openConnected,
  openReady
} from '../../../../test/session'

/**
 * Whether an element has the focus at the moment it is drawn. Later is too late: a key pressed in
 * between goes to another part of the page.
 */
async function hasFocusWhenDrawn(
  page: Page,
  selector: string,
  draw: () => Promise<void>
): Promise<boolean> {
  const drawn = await page.evaluateHandle((selector) => {
    const focused = new Promise<boolean>((resolve) => {
      // Called after React has changed the page, and before the page handles another key.
      const observer = new MutationObserver(() => {
        const element = document.querySelector(selector)
        if (!element) return
        observer.disconnect()
        resolve(element.contains(document.activeElement))
      })
      observer.observe(document.body, { attributes: true, childList: true, subtree: true })
    })
    return { focused }
  }, selector)
  await draw()
  return drawn.evaluate(({ focused }) => focused)
}

test('a question has the focus as soon as it is drawn', async () => {
  const page = await openReady()
  await page.keyboard.type('deploy@web-01')
  await page.keyboard.press('Enter')
  await change(page, { state: 'connecting' })

  const focused = await hasFocusWhenDrawn(page, '[role=dialog]', () =>
    change(page, { state: 'awaitingHostKey', hostKey })
  )

  expect(focused).toBe(true)
})

test('the terminal has the focus as soon as it is shown', async () => {
  const page = await openReady()
  await connect(page)

  const focused = await hasFocusWhenDrawn(page, '[data-hidden=false]', () =>
    change(page, { state: 'connected', keyExchange })
  )

  expect(focused).toBe(true)
})

test('the notice that a session ended has the focus as soon as it is drawn', async () => {
  const page = await openConnected()

  const focused = await hasFocusWhenDrawn(page, 'form[aria-label="Session ended"]', () =>
    change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  )

  expect(focused).toBe(true)
})

test('the address has the focus as soon as it is back', async () => {
  const page = await openReady()
  await connect(page)

  const focused = await hasFocusWhenDrawn(page, '[aria-label=Address]', () =>
    change(page, { state: 'ended', reason: 'refused', signInMethods: [] })
  )

  expect(focused).toBe(true)
})
