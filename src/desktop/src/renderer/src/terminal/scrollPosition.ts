import type { Terminal } from '@xterm/xterm'

/** The part of xterm.js that scrolls. */
interface Internals {
  _core?: { _viewport?: { _latestYDisp?: number } }
}

/**
 * xterm.js keeps the position of its scrollbar by itself. When lines break again in another width, it leaves
 * that where it was, and the next turn of the wheel jumps far away. Without the position, it takes that of
 * the lines that show the next time it draws.
 *
 * Without the internals that it expects, it changes nothing. The tests notice that.
 */
export function forgetScrollPosition(terminal: Terminal): void {
  const viewport = (terminal as unknown as Internals)._core?._viewport
  if (viewport && '_latestYDisp' in viewport) viewport._latestYDisp = undefined
}
