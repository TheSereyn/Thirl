import { useEffect, useRef } from 'react'
import type { Workspace, WorkspaceAction } from './workspace'

/** Long enough for a screen reader to notice a message, which it then reads in its own time. */
const LIFETIME = 10_000

/** Sessions that drop together do so within this time, mostly. */
const GATHERING = 200
/** The least time between two rounds of news, because sessions can also drop one by one. */
const PAUSE = 3000

interface AnnouncementsProps {
  workspace: Workspace
  dispatch: (action: WorkspaceAction) => void
}

/** Tells a screen reader what happens in the window, also in the panes that do not show. */
export function Announcements({ workspace, dispatch }: AnnouncementsProps): React.JSX.Element {
  const { messages, news, newsRound } = workspace
  const oldest = messages.at(0)?.id

  // Old news would mislead someone who reads the page later.
  useEffect(() => {
    if (oldest === undefined) return
    const timer = setTimeout(() => dispatch({ type: 'said', id: oldest }), LIFETIME)
    return () => clearTimeout(timer)
  }, [oldest, dispatch])

  const hasNews = news.size > 0
  const lastNews = useRef(-PAUSE)
  useEffect(() => {
    if (!hasNews) return
    const wait = Math.max(GATHERING, lastNews.current + PAUSE - performance.now())
    const timer = setTimeout(() => {
      lastNews.current = performance.now()
      dispatch({ type: 'hear' })
    }, wait)
    return () => clearTimeout(timer)
    // More news can come while a round goes out, and that needs a round of its own.
  }, [hasNews, newsRound, dispatch])

  return (
    <div className="visually-hidden" role="status" aria-atomic="false">
      {messages.map(({ id, text }) => (
        <p key={id}>{text}</p>
      ))}
    </div>
  )
}
