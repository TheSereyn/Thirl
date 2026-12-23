import { SearchAddon } from '@xterm/addon-search'
import type { Terminal } from '@xterm/xterm'

/** Beyond this many matches, marking them all would hold up the page. */
export const mostMatches = 1000

/** About as many rows as the search bar covers. */
const coveredRows = 5

/**
 * The current match is also selected, so it has the colour of the selection. Only that one has a line around
 * it. The colours of the ruler are never used, but the add-on asks for them.
 */
const marks = {
  matchBackground: '#5C4A1F',
  matchOverviewRuler: '#5C4A1F',
  activeMatchBorder: '#FFD285',
  activeMatchColorOverviewRuler: '#FFD285'
}

export interface Matches {
  /** Which one is current, counted from the oldest. Undefined when it is not among those that were counted. */
  current?: number
  /** Up to `mostMatches`. */
  count: number
}

export interface Search {
  /** Finds the newest match, or the one before or after the current one. An empty text finds nothing. */
  find: (text: string, matchCase: boolean, which: 'newest' | 'previous' | 'next') => void
  /** Takes the marks away. */
  stop: () => void
}

/**
 * Searches the lines that a terminal shows and keeps.
 *
 * @param onMatches Also called when the output changes them.
 */
export function searchIn(terminal: Terminal, onMatches: (matches: Matches) => void): Search {
  const addon = new SearchAddon({ highlightLimit: mostMatches })
  terminal.loadAddon(addon)
  addon.onDidChangeResults(({ resultIndex, resultCount }) =>
    onMatches({ current: resultIndex < 0 ? undefined : resultIndex + 1, count: resultCount })
  )

  return {
    find: (text, matchCase, which) => {
      const options = { caseSensitive: matchCase, decorations: marks }
      // It searches from the selection, and without one from the end.
      if (which === 'newest') {
        terminal.clearSelection()
        // By itself it does not notice that only the case matters now, and keeps the old matches.
        addon.clearDecorations()
      }
      if (which === 'next') addon.findNext(text, options)
      else addon.findPrevious(text, options)
      uncover(terminal)
    },
    stop: () => {
      addon.dispose()
      terminal.clearSelection()
    }
  }
}

/** Moves a match that lies under the search bar to the middle, unless there is nothing above it. */
function uncover(terminal: Terminal): void {
  const match = terminal.getSelectionPosition()
  if (!match) return
  const row = match.start.y - terminal.buffer.active.viewportY
  if (row < coveredRows) terminal.scrollLines(row - Math.floor(terminal.rows / 2))
}
