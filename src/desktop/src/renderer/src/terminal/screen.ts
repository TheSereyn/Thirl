import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal, type IBuffer } from '@xterm/xterm'
import type { TerminalSize } from '../../../shared/session'

/** Ends an escape sequence that was cut off. */
const CANCEL = '\x18'
const NORMAL_SCREEN = '\x1b[?1049l'
const SOFT_RESET = '\x1b[!p'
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
  focus: () => void
  clear: () => void
  dispose: () => void
}

export function openScreen(container: HTMLElement): Screen {
  const token = tokensOf(container)
  const terminal = new Terminal({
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
  terminal.open(container)
  drawWithWebgl(terminal)
  fit.fit()

  // Without a program that uses Tab, it moves the focus as everywhere else.
  let hasShell = false
  terminal.attachCustomKeyEventHandler(({ key }) => hasShell || key !== 'Tab')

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
      await write(terminal, `${CANCEL}${NORMAL_SCREEN}${SOFT_RESET}`)
      const buffer = terminal.buffer.active
      let row = terminal.rows
      while (row > 0 && isEmptyRow(buffer, row)) row--
      await write(terminal, `\x1b[${Math.max(row, 1)}H${row > 0 ? '\r\n' : ''}`)
    },
    release: () => {
      const isFullScreen = terminal.buffer.active.type === 'alternate'
      void write(terminal, `${CANCEL}${NO_REPORTS}${isFullScreen ? NORMAL_SCREEN : ''}`)
    },
    focus: () => terminal.focus(),
    clear: () => terminal.reset(),
    dispose: () => {
      observer.disconnect()
      terminal.dispose()
    }
  }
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
