import { useState } from 'react'

interface Rows {
  /** What a row needs, so that the arrows find it, and Tab stops only at the row that the user was at last. */
  row: (id: string) => { 'data-row': string; tabIndex: number; onFocus: () => void }
  /** For the element around all the rows. */
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void
}

/** Lets the user move along the rows of a list with the arrows, Home and End. */
export function useRows(ids: string[]): Rows {
  const [last, setLast] = useState<string>()
  const current = last !== undefined && ids.includes(last) ? last : ids[0]

  return {
    row: (id) => ({
      'data-row': id,
      tabIndex: id === current ? 0 : -1,
      onFocus: () => setLast(id)
    }),
    onKeyDown: (event) => {
      if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
      const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-row]')]
      const index = rows.findIndex((row) => row === event.target)
      if (index < 0) return
      const next = {
        ArrowUp: Math.max(index - 1, 0),
        ArrowDown: Math.min(index + 1, rows.length - 1),
        Home: 0,
        End: rows.length - 1
      }[event.key]
      if (next === undefined) return
      event.preventDefault()
      rows[next].focus()
    }
  }
}
