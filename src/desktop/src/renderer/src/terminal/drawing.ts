import type { Terminal } from '@xterm/xterm'

/** The time between two drawings during a flood, in milliseconds. Nobody can read what goes by. */
const floodInterval = 50

type Position = [column: number, row: number] | undefined

/** The part of xterm.js that draws. Its add-ons reach it in the same way. */
interface Internals {
  _core?: {
    _renderService?: {
      refreshRows?: (start: number, end: number, redrawOnly?: boolean) => void
      handleSelectionChanged?: (start: Position, end: Position, columnMode: boolean) => void
    }
  }
}

export interface Drawing {
  /** More output waits than the terminal handles at once. */
  setFlooding: (flooding: boolean) => void
}

/**
 * Makes xterm.js draw less, because drawing takes about half of the time in a flood. That leaves more of
 * it for the output, and for the rest of the page.
 *
 * Without the internals that it expects, it changes nothing. The tests notice that.
 */
export function drawLess(terminal: Terminal): Drawing {
  const service = (terminal as unknown as Internals)._core?._renderService
  if (!service?.refreshRows || !service.handleSelectionChanged) return { setFlooding: () => {} }

  // For the selection, xterm.js draws the whole terminal once more on every frame in which its text
  // scrolls, also when nothing is selected or the terminal does not show.
  const drawSelection = service.handleSelectionChanged.bind(service)
  let isSelectionDrawn = false
  service.handleSelectionChanged = (start, end, columnMode) => {
    const isSelected = start !== undefined && end !== undefined
    if (isSelected || isSelectionDrawn) drawSelection(start, end, columnMode)
    isSelectionDrawn = isSelected
  }

  const drawRows = service.refreshRows.bind(service)
  let isFlooding = false
  let drawnAt = 0
  let timer: number | undefined
  let waiting: { start: number; end: number } | undefined
  const drawWaiting = (): void => {
    clearTimeout(timer)
    timer = undefined
    drawnAt = performance.now()
    // A terminal that has gone in the meantime ignores this.
    if (waiting) drawRows(waiting.start, waiting.end)
    waiting = undefined
  }
  service.refreshRows = (start, end, redrawOnly) => {
    if (!isFlooding && !waiting) return drawRows(start, end, redrawOnly)
    waiting = {
      start: Math.min(start, waiting?.start ?? start),
      end: Math.max(end, waiting?.end ?? end)
    }
    const wait = drawnAt + floodInterval - performance.now()
    if (wait <= 0) drawWaiting()
    else timer ??= window.setTimeout(drawWaiting, wait)
  }

  return {
    setFlooding: (flooding) => {
      isFlooding = flooding
    }
  }
}
