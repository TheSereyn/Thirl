import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal } from '@xterm/xterm'
import type { TerminalSize } from '../../../shared/session'

/** A terminal on the page. */
export interface Screen {
  readonly size: TerminalSize
  /** Prints what the host sent. Resolves once the terminal has handled it. */
  print: (output: Uint8Array) => Promise<void>
  /** Calls back with what the user types. Returns a function that stops it. */
  onInput: (callback: (input: Uint8Array) => void) => () => void
  /** Calls back when the size changes. Returns a function that stops it. */
  onResize: (callback: (size: TerminalSize) => void) => () => void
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

  const observer = new ResizeObserver(() => fit.fit())
  observer.observe(container)

  return {
    get size() {
      return { columns: terminal.cols, rows: terminal.rows }
    },
    print: (output) => new Promise((resolve) => terminal.write(output, resolve)),
    onInput: (callback) => {
      const text = terminal.onData((data) => callback(new TextEncoder().encode(data)))
      // Reports of the mouse, which are bytes and not text.
      const bytes = terminal.onBinary((data) =>
        callback(Uint8Array.from(data, (character) => character.charCodeAt(0)))
      )
      return () => {
        text.dispose()
        bytes.dispose()
      }
    },
    onResize: (callback) => {
      const resized = terminal.onResize(({ cols, rows }) => callback({ columns: cols, rows }))
      return () => resized.dispose()
    },
    focus: () => terminal.focus(),
    clear: () => terminal.reset(),
    dispose: () => {
      observer.disconnect()
      terminal.dispose()
    }
  }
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
