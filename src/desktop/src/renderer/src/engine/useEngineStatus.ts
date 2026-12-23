import { useEffect, useState } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'

/** How the engine is doing, now and after every change. */
export function useEngineStatus(): EngineStatus {
  const [status, setStatus] = useState<EngineStatus>({ state: 'starting' })

  useEffect(() => {
    let changed = false
    const unsubscribe = window.api.engine.onStatus((next) => {
      changed = true
      setStatus(next)
    })
    window.api.engine
      .status()
      .then((current) => {
        // A change that arrived while we waited is newer than this answer.
        if (!changed) setStatus(current)
      })
      .catch(() => {
        if (!changed) setStatus({ state: 'failed', reason: 'no-answer' })
      })
    return () => {
      changed = true
      unsubscribe()
    }
  }, [])

  return status
}
