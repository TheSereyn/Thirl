import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import { defaultSettings, type Settings } from '../../../shared/settings'

export type SettingsProblem = 'unreadable' | 'unsaved'

export interface SettingsState {
  settings: Settings
  /** What went wrong with the file, until the user dismisses it. */
  problem: SettingsProblem | undefined
  /** Uses the changes at once, and saves them. */
  change: (changes: Partial<Settings>) => void
  dismiss: () => void
}

/** @param engine How the engine is doing, because it keeps the settings. */
export function useSettings(engine: EngineStatus['state']): SettingsState {
  const [stored, setStored] = useState(defaultSettings)
  /** What the user chose since Thirl started. It wins, also when the file is read later. */
  const [chosen, setChosen] = useState<Partial<Settings>>({})
  const [problem, setProblem] = useState<SettingsProblem>()
  /** What the user chose before the engine could save it. */
  const waiting = useRef<Partial<Settings>>(undefined)
  /** The calls go one after the other, so that a file is read before it changes, and the last choice stays. */
  const lastCall = useRef(Promise.resolve())

  const save = useCallback((changes: Partial<Settings>) => {
    lastCall.current = lastCall.current
      .then(() => window.api.settings.change(changes))
      .then(({ ok }) => {
        if (ok) setProblem((last) => (last === 'unsaved' ? undefined : last))
        else setProblem('unsaved')
      })
      .catch(console.error)
  }, [])

  useEffect(() => {
    if (engine !== 'running') return
    lastCall.current = lastCall.current
      .then(() => window.api.settings.read())
      .then((result) => {
        if (result.ok) setStored(result.value.settings)
        if (!result.ok || result.value.isUnreadable) setProblem('unreadable')
      })
      .catch(console.error)
  }, [engine])

  useEffect(() => {
    if (engine === 'starting' || !waiting.current) return
    save(waiting.current)
    waiting.current = undefined
  }, [engine, save])

  const change = useCallback(
    (changes: Partial<Settings>) => {
      setChosen((before) => ({ ...before, ...changes }))
      if (engine === 'starting') waiting.current = { ...waiting.current, ...changes }
      else save(changes)
    },
    [engine, save]
  )

  const dismiss = useCallback(() => setProblem(undefined), [])

  const settings = useMemo(() => ({ ...stored, ...chosen }), [stored, chosen])

  return { settings, problem, change, dismiss }
}
