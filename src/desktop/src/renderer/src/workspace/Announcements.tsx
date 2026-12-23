import { useEffect, useRef } from 'react'
import type { Message, WorkspaceAction } from './workspace'

/** Long enough for a screen reader to notice a message, which it then reads in its own time. */
const LIFETIME = 10_000

/** Sessions that drop together do so within this time, mostly. */
const GATHERING = 200
/** The least time between two rounds of news, because sessions can also drop one by one. */
const PAUSE = 3000

interface AnnouncementsProps {
  messages: Message[]
  dispatch: (action: WorkspaceAction) => void
}

/** Tells a screen reader what happens in the window, also in the panes that do not show. */
export function Announcements({ messages, dispatch }: AnnouncementsProps): React.JSX.Element {
  const oldest = messages.at(0)?.id

  // Old news would mislead someone who reads the page later.
  useEffect(() => {
    if (oldest === undefined) return
    const timer = setTimeout(() => dispatch({ type: 'said', id: oldest }), LIFETIME)
    return () => clearTimeout(timer)
  }, [oldest, dispatch])

  const hasNews = messages.some(({ isHeard }) => !isHeard)
  const lastNews = useRef(-PAUSE)
  useEffect(() => {
    if (!hasNews) return
    const wait = Math.max(GATHERING, lastNews.current + PAUSE - performance.now())
    const timer = setTimeout(() => {
      lastNews.current = performance.now()
      dispatch({ type: 'hear' })
    }, wait)
    return () => clearTimeout(timer)
  }, [hasNews, dispatch])

  return (
    <div className="visually-hidden" role="status" aria-atomic="false">
      {messages
        .filter(({ isHeard }) => isHeard)
        .map(({ id, text }) => (
          <p key={id}>{text}</p>
        ))}
    </div>
  )
}
