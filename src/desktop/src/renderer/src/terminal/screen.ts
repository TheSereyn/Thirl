import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal, type IBuffer } from '@xterm/xterm'
import { characterWidths } from './characterWidths'
import type { TerminalSize } from '../../../shared/session'

/** Ends an escape sequence that was cut off. */
const CANCEL = '\x18'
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
  /** Calls back with what the user types. Returns a function that stops it. */
  onInput: (callback: (input: Uint8Array) => void) => () => void
  /** Calls back when the size changes. Returns a function that stops it. */
  onResize: (callback: (size: TerminalSize) => void) => () => void
  /** Goes to the first empty line below the output, for a new shell. */
  goBelow: () => Promise<void>
  /** Takes the screen and the mouse back from a program that has gone, so that the output can be read and selected. */
  release: () => void
  setForScreenReader: (on: boolean) => void
  focus: () => void
  clear: () => void
  dispose: () => void
}

/** Tab belongs to the program in the terminal, so another key leaves it. */
Terminal.strings.promptLabel = 'Terminal. Press Ctrl+F6 to leave it.'

/** @param onLeave The user wants the focus out of the terminal. */
export function openScreen(container: HTMLElement, onLeave: () => void): Screen {
  const token = tokensOf(container)
  const terminal = new Terminal({
    // For the widths of characters.
    allowProposedApi: true,
    scrollback: 10_000,
    fontFamily: token('--font-family-mono'),
    fontSize: Number.parseFloat(token('--font-size-terminal')),
    theme: {
      background: token('--color-surface'),
      foreground: token('--color-text'),
      cursor: token('--color-primary'),
      selectionBackground: token('--color-selection')
    }
  })
  const fit = new FitAddon()
  terminal.loadAddon(fit)
  terminal.unicode.register(characterWidths)
  terminal.unicode.activeVersion = characterWidths.version
  ignoreRequests(terminal)
  let hasShell = false
  handleKeys(terminal, onLeave, () => hasShell)
  const stopPaste = handlePaste(terminal, container)
  terminal.open(container)
  drawWithWebgl(terminal)
  fit.fit()

  const observer = new ResizeObserver(() => fit.fit())
  observer.observe(container)

  return {
    get size() {
      return { columns: terminal.cols, rows: terminal.rows }
    },
    print: (output) => write(terminal, output),
    onInput: (callback) => {
      hasShell = true
      const text = terminal.onData((data) => callback(new TextEncoder().encode(data)))
      // Reports of the mouse, which are bytes and not text.
      const bytes = terminal.onBinary((data) =>
        callback(Uint8Array.from(data, (character) => character.charCodeAt(0)))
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
    focus: () => terminal.focus(),
    clear: () => {
      terminal.reset()
      void write(terminal, OWN_COLOURS)
    },
    dispose: () => {
      observer.disconnect()
      stopPaste()
      terminal.dispose()
    }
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

/** The keys that are for Thirl. All others go to the host. */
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

/** The letter on the key in the user's layout. For a layout without Latin letters, the one on a US keyboard. */
function letterOf({ key, code }: KeyboardEvent): string {
  return /^[ -~]$/.test(key) ? key.toLowerCase() : code.replace(/^Key/, '').toLowerCase()
}

/** Cleans what the user pastes, before xterm.js sends it. */
function handlePaste(terminal: Terminal, container: HTMLElement): () => void {
  const onPaste = (event: ClipboardEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    terminal.paste(withoutControls(event.clipboardData?.getData('text/plain') ?? ''))
  }
  // Before xterm.js, which listens further inside.
  container.addEventListener('paste', onPaste, { capture: true })
  return () => container.removeEventListener('paste', onPaste, { capture: true })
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

/** Rows count from 1 at the top of the screen, as in escape sequences. */
function isEmptyRow(buffer: IBuffer, row: number): boolean {
  return !buffer.getLine(buffer.baseY + row - 1)?.translateToString(true)
}

/**
 * WebGL is much faster with a graphics card. Without one, Chromium emulates it on the processor, which
 * is several times slower than the ordinary elements that xterm.js draws with otherwise.
 */
function drawWithWebgl(terminal: Terminal): void {
  if (!hasFastWebgl()) return
  try {
    const webgl = new WebglAddon()
    webgl.onContextLoss(() => webgl.dispose())
    terminal.loadAddon(webgl)
  } catch (error) {
    console.warn('The terminal is drawn without WebGL:', error)
  }
}

function hasFastWebgl(): boolean {
  const gl = document
    .createElement('canvas')
    .getContext('webgl2', { failIfMajorPerformanceCaveat: true })
  // A page can have only a few contexts, so this one is given back.
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return gl !== null
}

function tokensOf(element: HTMLElement): (name: string) => string {
  const style = getComputedStyle(element)
  return (name) => style.getPropertyValue(name).trim()
}
