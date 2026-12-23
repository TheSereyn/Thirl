import { SearchAddon, type ISearchDecorationOptions } from '@xterm/addon-search'
import type { IBuffer, IBufferLine, IBufferRange, IMarker, Terminal } from '@xterm/xterm'
import type { Scheme } from './schemes'

/** Beyond this many matches, marking them all would hold up the page. */
export const mostMatches = 1000

/** About as many rows as the search bar covers. */
const coveredRows = 5

/** The shortest time between two searches of output that keeps coming, in milliseconds. */
const rest = 1000

/** The most rows of one line that are searched as a whole. */
const longestLine = 32

export interface Matches {
  /** Which one is current, counted from the oldest. Undefined when it is not among those that were counted. */
  current?: number
  /** Up to `mostMatches`. */
  count: number
}

export interface Search {
  /** Finds the newest match, or the one before or after the current one. An empty text finds nothing. */
  find: (text: string, matchCase: boolean, which: 'newest' | 'previous' | 'next') => void
  /** Marks the matches again, after the terminal got other colours. */
  recolour: () => void
  /** Searches again what was printed while nobody could see it. */
  catchUp: () => void
  /** Takes the marks away. */
  stop: () => void
}

/**
 * Searches the lines that a terminal shows and keeps.
 *
 * @param isShown Tells whether it can be seen. If not, new output is not searched until `catchUp`.
 * @param onMatches Also called when the output changes them.
 */
export function searchIn(
  terminal: Terminal,
  isShown: () => boolean,
  onMatches: (matches: Matches) => void
): Search {
  const addon = new SearchAddon({ highlightLimit: mostMatches })
  const place = keepPlace(terminal)
  const output = watchOutput(terminal, isShown)
  // The add-on keeps its place in the selection of the terminal, and moves it when something is printed. That
  // would take away what the user selected, and Ctrl+C would copy a match instead of stopping a program.
  const seenByAddon: Terminal = Object.create(terminal, {
    getSelectionPosition: { value: place.get },
    select: { value: place.set },
    clearSelection: { value: place.forget },
    onWriteParsed: { value: output.onPrinted },
    buffer: { value: withoutLongLines(terminal) }
  })
  addon.activate(seenByAddon)
  addon.onDidChangeResults(({ resultIndex, resultCount }) =>
    onMatches({ current: resultIndex < 0 ? undefined : resultIndex + 1, count: resultCount })
  )
  // The add-on keeps this object, and reads it for each search.
  const decorations = marksIn(terminal)

  return {
    find: (text, matchCase, which) => {
      const options = { caseSensitive: matchCase, decorations }
      if (which === 'newest') {
        // Without a place, it searches from the end.
        place.forget()
        // By itself it does not notice that only the case matters now, and keeps the old matches.
        addon.clearDecorations()
      }
      if (which === 'next') addon.findNext(text, options)
      else addon.findPrevious(text, options)
      uncover(terminal, place.get())
    },
    recolour: () => {
      Object.assign(decorations, marksIn(terminal))
      output.again()
    },
    catchUp: output.catchUp,
    stop: () => {
      addon.dispose()
      output.stop()
      place.forget()
    }
  }
}

/** The colours of the matches, from the scheme of the terminal. */
function marksIn(terminal: Terminal): ISearchDecorationOptions {
  const { matchBackground, currentMatchBorder } = terminal.options.theme as Scheme
  return {
    matchBackground,
    // Only the current one has a line around it.
    activeMatchBorder: currentMatchBorder,
    // The ruler does not show, but the add-on asks for its colours.
    matchOverviewRuler: matchBackground,
    activeMatchColorOverviewRuler: currentMatchBorder
  }
}

interface KeptPlace {
  get: () => IBufferRange | undefined
  set: (column: number, row: number, length: number) => void
  forget: () => void
}

/** Remembers where the current match is, also when the lines move up. */
function keepPlace(terminal: Terminal): KeptPlace {
  let start: { marker: IMarker; column: number; length: number } | undefined
  const forget = (): void => {
    start?.marker.dispose()
    start = undefined
  }
  return {
    get: () => {
      if (!start || start.marker.isDisposed) return undefined
      const { marker, column, length } = start
      const last = column + length - 1
      return {
        start: { x: column, y: marker.line },
        end: {
          x: (last % terminal.cols) + 1,
          y: marker.line + Math.floor(last / terminal.cols)
        }
      }
    },
    set: (column, row, length) => {
      forget()
      const { baseY, cursorY } = terminal.buffer.active
      start = { marker: terminal.registerMarker(row - baseY - cursorY), column, length }
    },
    forget
  }
}

/**
 * The lines of a terminal, with very long ones cut in parts. For each row of a line, the add-on searches the
 * whole line again. So a line of 1 MB would hold up the page for minutes. A match is not found where two
 * parts meet.
 */
function withoutLongLines(terminal: Terminal): { readonly active: IBuffer } {
  const getLine = (row: number): IBufferLine | undefined => {
    const lines = terminal.buffer.active
    const line = lines.getLine(row)
    if (!line?.isWrapped || row % longestLine > 0) return line
    for (let before = row - 1; before > row - longestLine; before--) {
      if (!lines.getLine(before)?.isWrapped) return line
    }
    return Object.create(line, { isWrapped: { value: false } })
  }
  return {
    get active() {
      return Object.create(terminal.buffer.active, { getLine: { value: getLine } })
    }
  }
}

interface WatchedOutput {
  /** Calls back when something was printed, but not more often than the page can take. */
  onPrinted: (callback: () => void) => { dispose: () => void }
  catchUp: () => void
  /** Calls back as if something was printed. */
  again: () => void
  stop: () => void
}

function watchOutput(terminal: Terminal, isShown: () => boolean): WatchedOutput {
  let callback: (() => void) | undefined
  let hasNew = false
  let timer: number | undefined
  let nextAt = 0
  const tell = (): void => {
    timer = undefined
    if (!hasNew || !isShown()) return
    hasNew = false
    nextAt = performance.now() + rest
    callback?.()
  }
  const plan = (): void => {
    timer ??= window.setTimeout(tell, Math.max(0, nextAt - performance.now()))
  }
  const again = (): void => {
    hasNew = true
    if (isShown()) plan()
  }
  const printed = terminal.onWriteParsed(again)
  return {
    onPrinted: (listener) => {
      callback = listener
      return { dispose: () => (callback = undefined) }
    },
    catchUp: () => {
      if (hasNew) plan()
    },
    again,
    stop: () => {
      printed.dispose()
      clearTimeout(timer)
    }
  }
}

/** Moves a match that lies under the search bar to the middle, unless there is nothing above it. */
function uncover(terminal: Terminal, match: IBufferRange | undefined): void {
  if (!match) return
  const row = match.start.y - terminal.buffer.active.viewportY
  if (row < coveredRows) terminal.scrollLines(row - Math.floor(terminal.rows / 2))
}
