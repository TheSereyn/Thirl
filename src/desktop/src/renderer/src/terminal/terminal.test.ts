import { chromium, type Page } from '@playwright/test'
import { expect, inject, onTestFinished, test } from 'vitest'
import { installFakeApi } from '../../../../test/fakeApi'
import {
  calls,
  change,
  connect,
  expectFocus,
  connected,
  openAnother,
  openConnected,
  openReady,
  print,
  rows,
  screen,
  TERMINAL
} from '../../../../test/session'
import type { SessionStatus } from '../../../shared/session'

/** Everything that the terminal sent to the host. */
async function sent(page: Page): Promise<string> {
  return (await calls(page, 'write')).map((call) => call[2]).join('')
}

/** Where the first character of the terminal is. The mouse goes there itself, because xterm.js covers the text. */
async function topLeftOf(page: Page): Promise<{ x: number; y: number }> {
  const box = await page.locator('.xterm-rows').boundingBox()
  if (!box) throw new Error('The terminal is not on the page.')
  return box
}

async function selectFirstWord(page: Page, text: string): Promise<void> {
  await print(page, text)
  await expect.poll(() => rows(page)).toEqual([text])
  const { x, y } = await topLeftOf(page)
  await page.mouse.dblclick(x + 5, y + 5)
}

interface Clipboard {
  read: () => Promise<string>
  write: (text: string) => Promise<void>
}

/** Lets the test use the clipboard. The interface itself may not. */
async function clipboardOf(page: Page): Promise<Clipboard> {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  return {
    read: () => page.evaluate(() => navigator.clipboard.readText()),
    write: (text: string) => page.evaluate((text) => navigator.clipboard.writeText(text), text)
  }
}

test.each([
  ['Post-quantum', { name: 'mlkem768x25519-sha256', isPostQuantum: true }],
  ['Classical', { name: 'curve25519-sha256', isPostQuantum: false }]
])('says in words that a key exchange is %s, and names it', async (kind, keyExchange) => {
  const page = await openReady()
  await connect(page)

  await change(page, {
    state: 'connected',
    protection: { kind: 'encrypted', keyExchange, olderAlgorithms: [] },
    canBreak: false
  })

  await page.getByText(`${kind} ${keyExchange.name}`).waitFor()
})

test('says in words that a session relies on older algorithms, and names them', async () => {
  const page = await openReady()
  await connect(page)

  await change(page, {
    state: 'connected',
    protection: {
      kind: 'encrypted',
      keyExchange: { name: 'mlkem768x25519-sha256', isPostQuantum: true },
      olderAlgorithms: ['ssh-rsa', 'aes128-cbc']
    },
    canBreak: false
  })

  await page.getByText('Older algorithms ssh-rsa, aes128-cbc').waitFor()
  expect(await page.getByText('Post-quantum').count()).toBe(0)
})

test('Ctrl+C goes to the host when nothing is selected', async () => {
  const page = await openConnected()
  await print(page, 'hello')

  await page.keyboard.press('Control+c')

  await expect.poll(() => sent(page)).toBe('\x03')
})

test.each(['Control+c', 'Control+Shift+C', 'Control+Insert'])(
  '%s copies what is selected, and sends nothing',
  async (key) => {
    const page = await openConnected()
    const clipboard = await clipboardOf(page)
    await clipboard.write('before')
    await selectFirstWord(page, 'hello world')

    await page.keyboard.press(key)

    await expect.poll(clipboard.read).toBe('hello')
    expect(await sent(page)).toBe('')
    // The selection is gone, so the next one is for the host again.
    await page.keyboard.press('Control+c')
    await expect.poll(() => sent(page)).toBe('\x03')
  }
)

test('Ctrl+C that is held down copies, and does not stop a program', async () => {
  const page = await openConnected()
  await selectFirstWord(page, 'hello world')

  await page.keyboard.down('Control')
  await page.keyboard.down('c')
  await page.keyboard.down('c')
  await page.keyboard.down('c')
  await page.keyboard.up('c')
  await page.keyboard.up('Control')
  await page.keyboard.type('x')

  await expect.poll(() => sent(page)).toBe('x')
})

test.each([
  ['Dvorak', 'c', 'KeyI', 67, ''],
  ['Russian', 'с', 'KeyC', 67, ''],
  ['Dvorak, on the place of C', 'j', 'KeyC', 74, '\n']
])('copies with the letter C of the layout: %s', async (_name, key, code, keyCode, expected) => {
  const page = await openConnected()
  await selectFirstWord(page, 'hello world')

  await page.evaluate(
    ([key, code, keyCode]) => {
      const init = { key, code, keyCode, ctrlKey: true, bubbles: true, cancelable: true }
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', init as KeyboardEventInit))
    },
    [key, code, keyCode] as const
  )
  await page.keyboard.type('x')

  await expect.poll(() => sent(page)).toBe(`${expected}x`)
})

test('the colours that one host chose do not stay for the next', async () => {
  const page = await openConnected()
  const background = (): Promise<string> =>
    page
      .locator('.xterm-scrollable-element')
      .evaluate((element) => getComputedStyle(element).backgroundColor)
  const own = await background()
  await print(page, 'hello\x1b]10;#123456\x07\x1b]11;#123456\x07')
  await expect.poll(background).toBe('rgb(18, 52, 86)')

  await change(page, { state: 'ended', reason: 'shellEnded' } as SessionStatus)
  await page.getByRole('button', { name: 'Reconnect' }).click()
  await change(page, { state: 'connecting' })
  await change(page, connected)

  await expect.poll(background).toBe(own)
})

test('Ctrl+Shift+C without a selection neither copies nor stops a program', async () => {
  const page = await openConnected()
  const clipboard = await clipboardOf(page)
  await clipboard.write('before')
  await print(page, 'hello')

  await page.keyboard.press('Control+Shift+C')
  await page.keyboard.type('x')

  await expect.poll(() => sent(page)).toBe('x')
  expect(await clipboard.read()).toBe('before')
})

test.each(['Control+Shift+V', 'Shift+Insert'])('%s pastes', async (key) => {
  const page = await openConnected()
  const clipboard = await clipboardOf(page)
  await clipboard.write('one\ntwo\tü')

  await page.keyboard.press(key)

  await expect.poll(() => sent(page)).toBe('one\rtwo\tü')
})

test('Ctrl+V goes to the host, where programs such as vim use it', async () => {
  const page = await openConnected()
  const clipboard = await clipboardOf(page)
  await clipboard.write('pasted')

  await page.keyboard.press('Control+v')

  await expect.poll(() => sent(page)).toBe('\x16')
})

test.each([
  ['the end of a paste', 'a\x1b[201~b', 'a[201~b'],
  ['an end inside another', 'a\x1b[20\x1b[201~1~b', 'a[20[201~1~b'],
  ['an end in one byte', 'a\x9b201~b', 'a201~b'],
  ['other control characters', 'a\x03\x04\x7f\x00b', 'ab']
])('a paste arrives as one, and cannot smuggle in %s', async (_name, text, expected) => {
  const page = await openConnected()
  await print(page, '\x1b[?2004hready>')
  await expect.poll(() => rows(page)).toEqual(['ready>'])

  await page.evaluate((text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    const paste = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
    document.activeElement?.dispatchEvent(paste)
  }, `${text}\nls`)

  await expect.poll(() => sent(page)).toBe(`\x1b[200~${expected}\rls\x1b[201~`)
})

test.each([
  ['is ^, as in the US', '^'],
  ['is &, as in Germany', '&'],
  ['is 6, as in France', '6'],
  ['waits for a letter to put an accent on', 'Dead']
])('Ctrl+Shift+6 sends one byte, 30, where the key %s', async (_, key) => {
  const page = await openConnected()
  const keyboard = await page.context().newCDPSession(page)
  // The modifiers are Ctrl and Shift.
  const six = { key, code: 'Digit6', windowsVirtualKeyCode: 54, modifiers: 2 + 8 }

  await page.keyboard.down('Control')
  await page.keyboard.down('Shift')
  await keyboard.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...six })
  await keyboard.send('Input.dispatchKeyEvent', { type: 'keyUp', ...six })
  await page.keyboard.up('Shift')
  await page.keyboard.up('Control')
  await page.keyboard.press('Shift+Digit6')
  await page.keyboard.press('Digit6')

  await expect
    .poll(() => calls(page, 'write'))
    .toEqual([
      ['write', 'session-1', '\x1e'],
      ['write', 'session-1', '^'],
      ['write', 'session-1', '6']
    ])
})

test('keeps 10,000 lines above the screen', async () => {
  const page = await openConnected()
  const height = await page.locator('.xterm-rows > div').count()

  const count = 10_500
  await print(page, Array.from({ length: count }, (_, index) => `line ${index + 1}\r\n`).join(''))
  await expect.poll(async () => (await rows(page)).at(-1), { timeout: 5_000 }).toBe(`line ${count}`)
  for (let step = 0; step * (height - 1) <= 10_000; step++)
    await page.keyboard.press('Shift+PageUp')

  // The cursor stands on one more line, below the last.
  const first = count + 1 - (10_000 + height) + 1
  await expect.poll(async () => (await rows(page))[0], { timeout: 5_000 }).toBe(`line ${first}`)
}, 20_000)

// The answer to "where is the cursor?" tells how many columns the text took, as a program sees it.
test.each([
  ['an accented letter', 'é', 1],
  ['a letter and a separate accent', 'e\u0301', 1],
  ['a line for a border', '─', 1],
  ['a Chinese character', '漢', 2],
  ['a Korean syllable', '한', 2],
  ['a full-width letter', 'Ａ', 2],
  ['an emoji', '😀', 2],
  ['an old emoji', '⌚', 2],
  ['a flag', '🇳🇱', 2],
  ['a new emoji', '🫠', 2]
])(
  'gives %s the columns that hosts expect',
  async (_name, text, columns) => {
    const page = await openConnected()

    await print(page, `${text}\x1b[6n`)

    // Drawing the first emoji can take the system more than a second, because it loads another font.
    await expect.poll(() => sent(page), { timeout: 5_000 }).toBe(`\x1b[1;${columns + 1}R`)
    await expect.poll(() => rows(page)).toEqual([text])
  },
  10_000
)

test('nothing that a host prints reaches outside the terminal', async () => {
  const page = await openConnected()
  const clipboard = await clipboardOf(page)
  await clipboard.write('secret')
  const opened: string[] = []
  page.context().on('page', (popup) => opened.push(popup.url()))
  page.on('dialog', (dialog) => {
    opened.push(dialog.message())
    void dialog.dismiss()
  })
  const outside = (): Promise<string> =>
    page.evaluate(() => {
      const copy = document.documentElement.cloneNode(true) as HTMLElement
      copy.querySelector('.xterm')?.remove()
      return copy.outerHTML
    })
  const before = await outside()
  const url = page.url()

  await print(
    page,
    [
      '\x1b]0;evil\x07\x1b]1;evil\x07\x1b]2;evil\x07', // The title
      `\x1b]52;c;${btoa('evil')}\x07\x1b]52;c;?\x07\x1b]52;p;?\x1b\\`, // The clipboard
      '\x1b[8;5;5t\x1b[3;0;0t\x1b[2t\x1b[9;1t', // The window's size and place
      '\x1b[11t\x1b[13t\x1b[14t\x1b[18t\x1b[19t\x1b[20t\x1b[21t', // Questions about the window
      '\x1b]8;;https://example.com\x07hidden link\x1b]8;;\x07 https://example.com/plain\r\n',
      '<img src=x onerror=alert(1)><b>bold</b>\r\n',
      'end'
    ].join('')
  )
  await expect.poll(async () => (await rows(page)).at(-1)).toBe('end')
  const { x, y } = await topLeftOf(page)
  for (const link of [x + 20, x + 200]) {
    await page.mouse.click(link, y + 5)
    await page.keyboard.down('Control')
    await page.mouse.click(link, y + 5)
    await page.keyboard.up('Control')
  }

  expect(await rows(page)).toEqual([
    'hidden link https://example.com/plain',
    '<img src=x onerror=alert(1)><b>bold</b>',
    'end'
  ])
  expect(await clipboard.read()).toBe('secret')
  expect(await sent(page)).toBe('')
  expect(opened).toEqual([])
  expect(page.url()).toBe(url)
  expect(await outside()).toBe(before)
  expect(await page.locator('.xterm a, .xterm img').count()).toBe(0)
})

test('Ctrl+F6 leaves the terminal, and Tab stays with the host', async () => {
  const page = await openConnected()
  await expectFocus(page, TERMINAL)

  await page.keyboard.press('Tab')
  await expect.poll(() => sent(page)).toBe('\t')
  await page.keyboard.press('Control+F6')

  const focused = page.locator(':focus')
  expect(await focused.getAttribute('role')).toBe('tab')
  // And from there as everywhere else.
  const names = [
    'New tab',
    'Screen reader mode',
    'Settings',
    'Add host',
    'New folder',
    'deploy@web-01\nconnected',
    'Save host',
    'End session',
    'Search'
  ]
  for (const name of names) {
    await page.keyboard.press('Tab')
    expect((await focused.getAttribute('aria-label')) ?? (await focused.innerText())).toBe(name)
  }
  await page.keyboard.press('Tab')
  await expectFocus(page, TERMINAL)
  expect(await sent(page)).toBe('\t')
})

test('screen reader mode offers what is printed as text', async () => {
  const page = await openConnected()
  const mode = page.getByRole('button', { name: 'Screen reader mode' })
  const text = page.locator('.xterm-accessibility')
  expect(await mode.getAttribute('aria-pressed')).toBe('false')
  expect(await text.count()).toBe(0)

  await mode.press('Enter')
  await print(page, 'hello')

  expect(await mode.getAttribute('aria-pressed')).toBe('true')
  await text.getByText('hello').first().waitFor()

  await mode.press('Enter')
  await expect.poll(() => text.count()).toBe(0)
})

/** Opens the interface with a session that has a shell, in a browser that seems to have a graphics card. */
async function openWithWebgl(): Promise<Page> {
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  })
  onTestFinished(() => browser.close())
  const page = await browser.newPage()
  await page.addInitScript(installFakeApi)
  await page.addInitScript(() => {
    // There is no graphics card here, so WebGL is emulated, which the terminal would refuse.
    const getContext = HTMLCanvasElement.prototype.getContext as (...args: unknown[]) => unknown
    const contexts = new Set<WebGL2RenderingContext>()
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
      const context = getContext.call(this, type)
      if (context instanceof WebGL2RenderingContext) contexts.add(context)
      return context
    } as typeof HTMLCanvasElement.prototype.getContext
    Object.assign(window, {
      contextsInUse: () => [...contexts].filter((context) => !context.isContextLost()).length
    })
  })
  await page.goto(inject('pageUrl'))
  await page.getByText('Ready to connect').waitFor()
  await connect(page)
  await change(page, connected)
  return page
}

/** How many terminals that show are drawn with WebGL, and how many contexts the page holds. */
async function webglUse(page: Page): Promise<{ drawn: number; held: number }> {
  return {
    drawn: await page.locator('.xterm-screen canvas').filter({ visible: true }).count(),
    held: await page.evaluate(() =>
      (window as unknown as { contextsInUse: () => number }).contextsInUse()
    )
  }
}

test('a hidden terminal draws nothing, and shows everything once its tab does', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  const drawings = await page.evaluateHandle(() => {
    const drawings: MutationRecord[] = []
    const hidden = document.querySelector('.xterm-rows')!
    new MutationObserver((changes) => drawings.push(...changes)).observe(hidden, {
      childList: true,
      subtree: true
    })
    return drawings
  })

  for (let line = 1; line <= 100; line++) await print(page, `line ${line}\r\n`, 'session-1')
  await expect.poll(() => page.evaluate(() => window.fake.unread('session-1'))).toBe(0)
  await page.waitForTimeout(200)

  expect(await drawings.evaluate((all) => all.length)).toBe(0)
  await page.keyboard.press('Control+Tab')
  await expect.poll(async () => (await rows(page)).at(-1)).toBe('line 100')
})

test('a flood in a hidden tab arrives whole', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  // Three bytes each, so that some of them fall between the pieces that a terminal handles at once.
  const sent = '€'.repeat(70) + '\r\n'

  await page.evaluate((sent) => window.fake.print(sent.repeat(2000) + 'the end', 'session-1'), sent)
  await page.keyboard.press('Control+Tab')

  // The focus draws the last row by itself, a moment before the others.
  await expect
    .poll(async () => {
      const [last, ...others] = (await rows(page)).toReversed()
      return [last, ...new Set(others)]
    })
    .toEqual(['the end', '€'.repeat(70)])
})

test('a flood is drawn only now and then, and its end at once', async () => {
  const page = await openConnected()
  const { drawings, limit } = await page.evaluate(async () => {
    const shown = document.querySelector('.xterm-rows')!
    let drawings = 0
    new MutationObserver(() => drawings++).observe(shown, { childList: true, subtree: true })
    const start = performance.now()
    for (let batch = 0; batch < 20; batch++) window.fake.print('flood\r\n'.repeat(30_000))
    window.fake.print('the end')
    while (!shown.textContent?.includes('the end')) {
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
    // Twenty a second, and the first and the last.
    return { drawings, limit: (performance.now() - start) / 50 + 2 }
  })

  expect(drawings).toBeGreaterThan(2)
  expect(drawings).toBeLessThanOrEqual(limit)
})

test('goes on drawing when WebGL stops working', async () => {
  const page = await openWithWebgl()
  await print(page, 'before')
  const canvas = page.locator('.xterm-screen canvas')
  await expect.poll(() => canvas.count()).toBeGreaterThan(0)
  expect(await page.locator('.xterm-rows').count()).toBe(0)

  await canvas.evaluateAll((all) => {
    for (const element of all as HTMLCanvasElement[]) {
      element.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
    }
  })

  // xterm.js first waits a few seconds for the graphics card to come back.
  await expect.poll(() => rows(page), { timeout: 10_000 }).toEqual(['before'])
  await print(page, ' and after')
  await expect.poll(() => rows(page)).toEqual(['before and after'])
}, 20_000)

test('draws with ordinary elements when the page can have no more WebGL', async () => {
  const page = await openWithWebgl()
  await page.evaluate(() => {
    const getContext = HTMLCanvasElement.prototype.getContext as (...args: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
      return type === 'webgl2' ? null : getContext.call(this, type)
    } as typeof HTMLCanvasElement.prototype.getContext
  })

  await openAnother(page, 'deploy@web-02')
  await print(page, 'drawn all the same')

  await expect.poll(() => rows(page)).toEqual(['drawn all the same'])
}, 20_000)

test('a terminal draws with WebGL only while it shows', async () => {
  const page = await openWithWebgl()
  // xterm.js adds one canvas with a context, and one for links.
  const alone = { drawn: 2, held: 1 }
  await expect.poll(() => webglUse(page)).toEqual(alone)

  for (const address of ['deploy@web-02', 'deploy@web-03']) {
    await openAnother(page, address)
    await expect.poll(() => webglUse(page)).toEqual(alone)
  }

  // What came while it did not show is there, and drawn with WebGL again.
  await print(page, 'while hidden', 'session-1')
  await page.keyboard.press('Control+Tab')
  await expect.poll(() => webglUse(page)).toEqual(alone)
  expect(await page.locator('.xterm-rows').filter({ visible: true }).count()).toBe(0)
}, 20_000)

test.each([1100, 760, 700, 640, 560, 480])(
  'leaves the terminal most of a window that is %i wide',
  async (width) => {
    const page = await openConnected()

    // Fonts differ between systems, so this also tries a wide one.
    for (const letterSpacing of ['normal', '2px']) {
      await page.evaluate((value) => (document.body.style.letterSpacing = value), letterSpacing)
      await page.setViewportSize({ width, height: 420 })

      const terminal = await page.getByTestId('terminal').boundingBox()
      expect(terminal?.height).toBeGreaterThan(420 / 2)
    }
  }
)

/** Prints numbered lines that are wider than a narrow window, and waits for the last one. */
async function printRows(page: Page, count: number): Promise<void> {
  await page.evaluate((count) => {
    let output = ''
    for (let number = 1; number <= count; number++) {
      output += `${`row ${number} `.padEnd(100, 'x')}\r\n`
    }
    window.fake.print(output)
  }, count)
  await expect.poll(() => screen(page)).toContain(`row ${count} `)
}

test('a full terminal keeps its oldest line when the window gets narrow, and when it is wide again', async () => {
  const page = await openConnected()
  await printRows(page, 9_000)
  const toTop = async (): Promise<void> => {
    await page.locator('.xterm').hover()
    const slider = await page.locator('.scrollbar.vertical .slider').boundingBox()
    await page.mouse.move(slider!.x + 2, slider!.y + slider!.height / 2)
    await page.mouse.down()
    await page.mouse.move(slider!.x + 2, 0)
    await page.mouse.up()
  }
  const { width, height } = page.viewportSize()!

  await page.setViewportSize({ width: 700, height })
  await expect.poll(() => rows(page).then((all) => all[0]!.length)).toBeLessThan(100)
  await toTop()
  await expect.poll(() => screen(page)).toMatch(/^row 1 x/)

  await page.setViewportSize({ width, height })
  await toTop()
  await expect.poll(() => screen(page)).toMatch(/^row 1 x+\s+row 2 /)
})

test('after a new size, the wheel goes on from the lines that show', async () => {
  const page = await openConnected()
  await printRows(page, 1_000)
  // From the first turn on, xterm.js remembers where it is.
  await page.locator('.xterm').hover()
  await page.mouse.wheel(0, -100)
  await expect.poll(() => screen(page)).not.toContain('row 1000 ')
  await page.mouse.wheel(0, 100)
  await expect.poll(() => screen(page)).toContain('row 1000 ')
  await page.setViewportSize({ width: 700, height: page.viewportSize()!.height })
  await expect.poll(() => rows(page).then((all) => all[0]!.length)).toBeLessThan(100)
  const firstRow = async (): Promise<number> => Number(/row (\d+) /.exec(await screen(page))?.[1])
  const before = await firstRow()

  await page.locator('.xterm').hover()
  await page.mouse.wheel(0, -100)

  await expect.poll(firstRow).toBeLessThan(before)
  expect(await firstRow()).toBeGreaterThan(before - 20)
})

test('Ctrl+Shift with an arrow is for the host', async () => {
  const page = await openConnected()

  await page.keyboard.press('Control+Shift+ArrowLeft')

  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-1', '\x1b[1;6D']])
})
