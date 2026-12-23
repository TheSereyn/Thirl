import { useEffect } from 'react'
import type { Message, WorkspaceAction } from './workspace'

/** Long enough for a screen reader to notice a message, which it then reads in its own time. */
const LIFETIME = 10_000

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

  return (
    <div className="visually-hidden" role="status" aria-atomic="false">
      {messages.map(({ id, text }) => (
        <p key={id}>{text}</p>
      ))}
    </div>
  )
}
