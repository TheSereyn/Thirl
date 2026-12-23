import { useEffect, useRef, useState } from 'react'
import { usePaneFocus } from '../pane/paneFocus'
import type { Screen } from './screen'
import { mostMatches, type Matches, type Search } from './search'
import styles from './SearchBar.module.css'

interface SearchBarProps {
  screen: Screen
  /** Changes when the user asks for the search again, which puts the focus back in the field. */
  asked: number
  onClose: () => void
}

/** Finds text in the output of one session. It starts at the end, because the user looks for what went by. */
export function SearchBar({ screen, asked, onClose }: SearchBarProps): React.JSX.Element {
  const field = useRef<HTMLInputElement>(null)
  const search = useRef<Search>(null)
  const [matchCase, setMatchCase] = useState(false)
  const [matches, setMatches] = useState<Matches>()

  usePaneFocus(field, asked)

  useEffect(() => {
    const started = screen.search(setMatches)
    search.current = started
    return () => started.stop()
  }, [screen])

  const find = (which: 'newest' | 'previous' | 'next', withCase = matchCase): void => {
    const text = field.current?.value ?? ''
    search.current?.find(text, withCase, which)
    if (!text) setMatches(undefined)
  }

  return (
    <form
      className={styles.bar}
      role="search"
      aria-label="Search this session"
      onSubmit={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
      <input
        ref={field}
        className={styles.field}
        aria-label="Search for"
        placeholder="Search"
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        onChange={() => find('newest')}
        onKeyDown={(event) => {
          if (event.key === 'Enter') find(event.shiftKey ? 'next' : 'previous')
        }}
      />
      <span className={styles.count} role="status">
        {matches && describe(matches)}
      </span>
      <button
        type="button"
        aria-label="Match case"
        aria-pressed={matchCase}
        title="Match case"
        onClick={() => {
          setMatchCase(!matchCase)
          find('newest', !matchCase)
        }}
      >
        Aa
      </button>
      <button
        type="button"
        aria-label="Previous match"
        title="Previous match (Enter)"
        onClick={() => find('previous')}
      >
        ↑
      </button>
      <button
        type="button"
        aria-label="Next match"
        title="Next match (Shift+Enter)"
        onClick={() => find('next')}
      >
        ↓
      </button>
      <button type="button" aria-label="Close search" title="Close search (Esc)" onClick={onClose}>
        ×
      </button>
    </form>
  )
}

function describe({ current, count }: Matches): string {
  if (count === 0) return 'No matches'
  const all = count < mostMatches ? `${count}` : `more than ${(count - 1).toLocaleString('en')}`
  return current === undefined ? `${all} matches` : `${current} of ${all}`
}
