import { useLayoutEffect, useRef } from 'react'
import { describeAttention } from '../session/words'
import { countAttention, type Workspace, type WorkspaceAction } from './workspace'

interface AttentionProps {
  workspace: Workspace
  dispatch: (action: WorkspaceAction) => void
}

/**
 * Counts the sessions that reconnect or need the user, so that none is forgotten in a hidden tab, and goes to the
 * next one. A screen reader hears of each change as news, and not from here.
 */
export function Attention({ workspace, dispatch }: AttentionProps): React.JSX.Element | null {
  const text = describeAttention(countAttention(workspace))
  return text ? <NextButton text={text} dispatch={dispatch} /> : null
}

function NextButton({
  text,
  dispatch
}: {
  text: string
  dispatch: AttentionProps['dispatch']
}): React.JSX.Element {
  const button = useRef<HTMLButtonElement>(null)

  // It goes away when there is nothing left. The focus would go with it.
  useLayoutEffect(() => {
    const element = button.current
    return () => {
      if (element === document.activeElement) dispatch({ type: 'return' })
    }
  }, [dispatch])

  return (
    <button ref={button} title="Go to the next one" onClick={() => dispatch({ type: 'attend' })}>
      {text}
    </button>
  )
}
