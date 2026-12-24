import { FitAddon } from '@xterm/addon-fit'
import { Terminal, type IBuffer, type ITerminalOptions } from '@xterm/xterm'
import { characterWidths } from './characterWidths'
import { drawLess } from './drawing'
import { letterOf } from './keys'
import { fontFamilyOf, type Look } from './look'
import { schemes } from './schemes'
import { forgetScrollPosition } from './scrollPosition'
import { searchIn, type Matches, type Search } from './search'
import { drawWithWebgl } from './webgl'
import { freeMemoryOf } from '../../../shared/freeMemory'
import type { TerminalSize } from '../../../shared/session'

/** Ends an escape sequence that was cut off. */
const CANCEL = '\x18'
/** What Ctrl+Shift+6 sends. It stops a command on Cisco equipment. */
const RECORD_SEPARATOR = '\x1e'
/** How many lines a terminal keeps above the screen. */
const scrollback = 10_000
/** The most output that a terminal handles at once, in bytes. A few milliseconds of work. */
const pieceSize = 16 * 1024
/** The engine collects this much, in bytes, only while the terminal cannot keep up. */
const floodSize = 64 * 1024
/** The longest time between two sizes of a terminal while the user drags, in milliseconds. */
const longestRest = 200
const NORMAL_SCREEN = '\x1b[?1049l'
const SOFT_RESET = '\x1b[!p'
/** The palette, and the colours of text, background and cursor. A host can change them all. */
const OWN_COLOURS = '\x1b]104\x07\x1b]110\x07\x1b]111\x07\x1b]112\x07'
/** No reports of the mouse, the focus or a paste. */
const NO_REPORTS = '\x1b[?1000;1002;1003;1004;1006;2004l'

/** A terminal on the page. */
export interface Screen {
  readonly size: TerminalSize
  /** Prints what the host sent. Resolves once the terminal has handled it. */
  print: (output: Uint8Array) => Promise<void>
  /** Calls back with what the user types or pastes. Returns a function that stops it. */
  onInput: (callback: (input: Uint8Array, isPaste: boolean) => void) => () => void
  /** Calls back when the size changes. Returns a function that stops it. */
  onResize: (callback: (size: TerminalSize) => void) => () => void
  /** Goes to the first empty line below the output, for a new shell. */
  goBelow: () => Promise<void>
  /** Takes the screen and the mouse back from a program that has gone, so that the output can be read and selected. */
  release: () => void
  setForScreenReader: (on: boolean) => void
  /** Changes its colours, font and line spacing. One that does not show gets its new size when it does. */
  setLook: (look: Look) => void
  /** Tells whether it can be seen. Only then does it use the graphics card. */
  setShown: (shown: boolean) => void
  /** Starts to search its lines. Calls back with the matches, also when the output changes them. */
  search: (onMatches: (matches: Matches) => void) => Search
  focus: () => void
  clear: () => void
  dispose: () => void
}

/** Tab belongs to the program in the terminal, so another key leaves it. */
Terminal.strings.promptLabel = 'Terminal. Press Ctrl+F6 to leave it.'

/** @param onLeave The user wants the focus out of the terminal. */
export function openScreen(container: HTMLElement, look: Look, onLeave: () => void): Screen {
  const terminal = new Terminal({
    // For the widths of characters.
    allowProposedApi: true,
    scrollback,
    // For schemes with faint colours. It changes them as they are drawn.
    minimumContrastRatio: 4.5,
    ...optionsFor(look)
  })
  const fit = new FitAddon()
  terminal.loadAddon(fit)
  terminal.unicode.register(characterWidths)
  terminal.unicode.activeVersion = characterWidths.version
  ignoreRequests(terminal)
  let hasShell = false
  handleKeys(terminal, onLeave, () => hasShell)
  const paste = handlePaste(terminal, container)
  terminal.open(container)
  const drawing = drawLess(terminal)
  /** The look that it should have. A hidden one gets it when it shows, because 100 would hold up the page. */
  let wanted = look
  let scheme = schemes[look.scheme]
  let isShown = false
  let search: Search | undefined
  let stopWebgl: (() => void) | undefined
  fitWithoutLoss(terminal, fit)

  const takeLook = (): void => {
    if (look === wanted) return
    look = wanted
    scheme = schemes[look.scheme]
    terminal.options = optionsFor(look)
    if (container.clientWidth > 0) fitWithoutLoss(terminal, fit)
    search?.recolour(scheme)
  }

  // A pane that does not show has no size. Its terminal keeps the one it had.
  const stopFitting = onResize(container, () => {
    if (container.clientWidth > 0) fitWithoutLoss(terminal, fit)
  })

  return {
    get size() {
      return { columns: terminal.cols, rows: terminal.rows }
    },
    print: async (output) => {
      drawing.setFlooding(output.length > floodSize)
      await writeInPieces(terminal, output, () => isShown)
      freeMemoryOf(output)
    },
    onInput: (callback) => {
      hasShell = true
      const text = terminal.onData((data) =>
        callback(new TextEncoder().encode(data), paste.isPasting())
      )
      // Reports of the mouse, which are bytes and not text.
      const bytes = terminal.onBinary((data) =>
        callback(
          Uint8Array.from(data, (character) => character.charCodeAt(0)),
          false
        )
      )
      return () => {
        hasShell = false
        text.dispose()
        bytes.dispose()
      }
    },
    onResize: (callback) => {
      const resized = terminal.onResize(({ cols, rows }) => callback({ columns: cols, rows }))
      return () => resized.dispose()
    },
    goBelow: async () => {
      // The last shell can have stopped inside an escape sequence, a full-screen program or a colour.
      await write(terminal, `${CANCEL}${NORMAL_SCREEN}${SOFT_RESET}${OWN_COLOURS}`)
      const buffer = terminal.buffer.active
      let row = terminal.rows
      while (row > 0 && isEmptyRow(buffer, row)) row--
      await write(terminal, `\x1b[${Math.max(row, 1)}H${row > 0 ? '\r\n' : ''}`)
    },
    release: () => {
      const isFullScreen = terminal.buffer.active.type === 'alternate'
      void write(terminal, `${CANCEL}${NO_REPORTS}${isFullScreen ? NORMAL_SCREEN : ''}`)
    },
    setForScreenReader: (on) => {
      terminal.options.screenReaderMode = on
    },
    setLook: (look) => {
      wanted = look
      if (isShown) takeLook()
    },
    setShown: (shown) => {
      isShown = shown
      if (shown) {
        takeLook()
        stopWebgl ??= drawWithWebgl(terminal)
        search?.catchUp()
      } else {
        stopWebgl?.()
        stopWebgl = undefined
      }
      // Each terminal has hundreds of style rules of its own. The page would try them all on the text of the
      // one that shows, on every frame.
      for (const style of container.querySelectorAll('style')) style.media = shown ? '' : 'not all'
    },
    search: (onMatches) => (search = searchIn(terminal, scheme, () => isShown, onMatches)),
    focus: () => terminal.focus(),
    clear: () => {
      terminal.reset()
      void write(terminal, OWN_COLOURS)
    },
    dispose: () => {
      stopFitting()
      paste.stop()
      stopWebgl?.()
      terminal.dispose()
    }
  }
}

/**
 * Gives a terminal the size of its container. In a narrower one, a long line takes several rows, and xterm.js
 * drops the oldest rows beyond its limit. So the limit goes up first, and then back to what the old lines need.
 */
function fitWithoutLoss(terminal: Terminal, fit: FitAddon): void {
  const columns = fit.proposeDimensions()?.cols ?? terminal.cols
  if (columns !== terminal.cols) {
    const { scrollback = 0 } = terminal.options
    terminal.options.scrollback = scrollback * Math.max(1, Math.ceil(terminal.cols / columns))
  }
  fit.fit()
  const needed = Math.max(scrollback, terminal.buffer.normal.length - terminal.rows)
  if (terminal.options.scrollback !== needed) terminal.options.scrollback = needed
  forgetScrollPosition(terminal)
}

/**
 * Calls back when an element has another size. A full terminal takes long to break its lines again, so while
 * the user drags, it rests four times as long as that took, up to a limit that nobody notices. It always
 * gets the last size.
 */
function onResize(element: HTMLElement, callback: () => void): () => void {
  let timer: number | undefined
  let nextAt = 0
  const run = (): void => {
    clearTimeout(timer)
    timer = undefined
    const start = performance.now()
    callback()
    const end = performance.now()
    nextAt = end + Math.min(4 * (end - start), longestRest)
  }
  const observer = new ResizeObserver(() => {
    const wait = nextAt - performance.now()
    if (wait <= 0) run()
    else timer ??= window.setTimeout(run, wait)
  })
  observer.observe(element)
  return () => {
    observer.disconnect()
    clearTimeout(timer)
  }
}

/**
 * What a host prints may change the terminal only. xterm.js ignores by itself what would move or rename
 * the window. These two are ignored here: links, which it would open, and the clipboard, which an add-on
 * would give to the host.
 */
function ignoreRequests(terminal: Terminal): void {
  const LINK = 8
  const CLIPBOARD = 52
  for (const request of [LINK, CLIPBOARD]) terminal.parser.registerOscHandler(request, () => true)
}

/** The keys that are for Thirl, and the one that xterm.js does not know. It sends all others to the host. */
function handleKeys(terminal: Terminal, onLeave: () => void, hasShell: () => boolean): void {
  let isCopying = false
  terminal.attachCustomKeyEventHandler((event) => {
    const { ctrlKey, shiftKey, altKey, metaKey, code } = event
    if (altKey || metaKey) return true
    // Without a program that uses Tab, it moves the focus as everywhere else.
    if (code === 'Tab' && !hasShell()) return false
    const isPressed = event.type === 'keydown'

    if (ctrlKey && !shiftKey && code === 'F6') {
      if (isPressed) onLeave()
      return false
    }

    // xterm.js sends nothing for it. The key counts, because its character differs between layouts.
    if (ctrlKey && shiftKey && code === 'Digit6') {
      if (isPressed) {
        event.preventDefault()
        terminal.input(RECORD_SEPARATOR)
      }
      return false
    }

    // Without a selection, Ctrl+C is for the host. But not while the key that copied is still down.
    const letter = letterOf(event)
    if (!event.repeat) isCopying = false
    const isCopy = letter === 'c' && (shiftKey || isCopying || terminal.hasSelection())
    if (ctrlKey && (isCopy || (code === 'Insert' && !shiftKey))) {
      if (isPressed) {
        isCopying = true
        event.preventDefault()
        if (terminal.hasSelection()) document.execCommand('copy')
        terminal.clearSelection()
      }
      return false
    }

    // The browser pastes, and handlePaste gets the text. The page itself may not read the clipboard.
    const isPaste = ctrlKey ? shiftKey && letter === 'v' : shiftKey && code === 'Insert'
    return !isPaste
  })
}

interface PasteHandler {
  /** What xterm.js sends right now is pasted, and not typed. */
  isPasting: () => boolean
  stop: () => void
}

/** Cleans what the user pastes, before xterm.js sends it. */
function handlePaste(terminal: Terminal, container: HTMLElement): PasteHandler {
  let isPasting = false
  const onPaste = (event: ClipboardEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    // It sends the text before this returns.
    isPasting = true
    try {
      terminal.paste(withoutControls(event.clipboardData?.getData('text/plain') ?? ''))
    } finally {
      isPasting = false
    }
  }
  // Before xterm.js, which listens further inside.
  container.addEventListener('paste', onPaste, { capture: true })
  return {
    isPasting: () => isPasting,
    stop: () => container.removeEventListener('paste', onPaste, { capture: true })
  }
}

/**
 * A program tells a paste from typing by the sequence around it. Text that holds the end of that
 * sequence could run commands. No control character has a use in a paste, except tabs and line ends.
 */
function withoutControls(text: string): string {
  return text.replace(/(?![\t\r\n])\p{Cc}/gu, '')
}

function write(terminal: Terminal, output: string | Uint8Array): Promise<void> {
  return new Promise((resolve) => terminal.write(output, resolve))
}

/**
 * xterm.js handles a piece as a whole. Between pieces, keys and other terminals get a turn. A terminal that
 * shows gives them one after 12 ms, as xterm.js does by itself, and a hidden one after each piece. So a
 * flood does not hold up the terminal that the user types in.
 */
async function writeInPieces(
  terminal: Terminal,
  output: Uint8Array,
  isShown: () => boolean
): Promise<void> {
  let start = 0
  for (; start + pieceSize < output.length; start += pieceSize) {
    const piece = output.subarray(start, start + pieceSize)
    if (isShown()) {
      terminal.write(piece)
    } else {
      await write(terminal, piece)
      await nextTurn()
    }
  }
  await write(terminal, output.subarray(start))
}

/** Lets the page do what waits. A timer would add a pause of its own when it is used again and again. */
function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })
}

/** Rows count from 1 at the top of the screen, as in escape sequences. */
function isEmptyRow(buffer: IBuffer, row: number): boolean {
  return !buffer.getLine(buffer.baseY + row - 1)?.translateToString(true)
}

function optionsFor({ scheme, font, fontSize, lineHeight }: Look): ITerminalOptions {
  return { theme: schemes[scheme], fontFamily: fontFamilyOf(font), fontSize, lineHeight }
}
