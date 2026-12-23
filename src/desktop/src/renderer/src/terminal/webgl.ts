import { WebglAddon } from '@xterm/addon-webgl'
import type { Terminal } from '@xterm/xterm'

/**
 * Beyond 16 contexts, Chromium drops the oldest one of the page, also when its terminal still shows. This
 * leaves some for terminals that are just being hidden.
 */
const maxContexts = 12
let contextsInUse = 0
let isFast: boolean | undefined

/**
 * Draws a terminal with WebGL, which is much faster with a graphics card. Without one, or when no context
 * is free, xterm.js goes on drawing with ordinary elements. Returns a function that goes back to those and
 * gives the context back.
 */
export function drawWithWebgl(terminal: Terminal): () => void {
  isFast ??= hasFastWebgl()
  if (!isFast || contextsInUse >= maxContexts) return () => {}

  const webgl = new WebglAddon()
  let context: WebGL2RenderingContext | undefined
  let isDrawing = true
  contextsInUse++
  const stop = (): void => {
    if (!isDrawing) return
    isDrawing = false
    contextsInUse--
    webgl.dispose()
    // The add-on leaves it to the garbage collector, which can take long.
    if (context) release(context)
  }
  webgl.onContextLoss(() => {
    // Perhaps the graphics card has gone.
    isFast = undefined
    stop()
  })
  try {
    terminal.loadAddon(webgl)
    context = contextOf(terminal)
  } catch (error) {
    console.warn('The terminal is drawn without WebGL:', error)
    stop()
  }
  return stop
}

/** Without a graphics card, Chromium emulates WebGL on the processor, which is several times slower than elements. */
function hasFastWebgl(): boolean {
  const context = document
    .createElement('canvas')
    .getContext('webgl2', { failIfMajorPerformanceCaveat: true })
  if (context) release(context)
  return context !== null
}

/** The add-on does not say which canvas is its own. The others on the terminal have a context of another kind. */
function contextOf(terminal: Terminal): WebGL2RenderingContext | undefined {
  const canvases = [...(terminal.element?.querySelectorAll('canvas') ?? [])]
  return canvases.map((canvas) => canvas.getContext('webgl2')).find((context) => context !== null)
}

function release(context: WebGL2RenderingContext): void {
  context.getExtension('WEBGL_lose_context')?.loseContext()
}
