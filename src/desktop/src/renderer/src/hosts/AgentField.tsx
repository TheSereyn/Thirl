import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { errorCodes, type Result } from '../../../shared/result'
import type { AgentChoice, AgentKey, AgentKeys } from '../../../shared/session'
import { SelectField } from '../controls/SelectField'
import { agentEmpty, agentNotRunning } from '../session/words'
import styles from './AgentField.module.css'

interface AgentFieldProps {
  /** Whether the engine can ask the agent. */
  ready: boolean
  choice: AgentChoice
  onChoice: (choice: AgentChoice) => void
}

/** Which key of the SSH agent signs in to a host. */
export function AgentField(props: AgentFieldProps): React.JSX.Element {
  const { ready, choice, onChoice } = props
  const { found, isLooking, refresh } = useAgentKeys(ready)
  const id = useId()
  const keys = found?.ok ? found.value.keys : []
  const isKnown = keys.some(({ fingerprint }) => fingerprint === choice.key)
  const { text, isProblem } = ready
    ? describeFound(found, isLooking)
    : { text: 'Thirl can ask your SSH agent once its engine runs.' }

  return (
    <div className={styles.field}>
      <div className={styles.row}>
        <SelectField
          label="Key"
          value={choice.key ?? ''}
          aria-describedby={`${id}-status ${id}-hint`}
          onChange={({ target }) => onChoice(target.value ? { key: target.value } : {})}
        >
          <option value="">Any key in the agent</option>
          {keys.map((key) => (
            <option key={key.fingerprint} value={key.fingerprint}>
              {nameOf(key)}
            </option>
          ))}
          {/* The user keeps what they chose, also while the agent does not have it. */}
          {choice.key && !isKnown && (
            <option value={choice.key}>
              {found?.ok ? 'Not in the agent now' : 'The chosen key'}
            </option>
          )}
        </SelectField>
        <button
          type="button"
          aria-label="Refresh the keys"
          aria-disabled={isLooking || !ready}
          onClick={refresh}
        >
          Refresh
        </button>
      </div>
      {choice.key && <p className={styles.fingerprint}>{choice.key}</p>}
      <p id={`${id}-status`} className={isProblem ? styles.problem : styles.hint} role="status">
        {text}
      </p>
      <p id={`${id}-hint`} className={styles.hint}>
        The private keys stay in the agent. If it has several, choose the one for this host, because
        many hosts allow only a few tries.
      </p>
    </div>
  )
}

function useAgentKeys(ready: boolean): {
  /** Undefined until Thirl has looked. */
  found?: Result<AgentKeys>
  isLooking: boolean
  refresh: () => void
} {
  const [found, setFound] = useState<Result<AgentKeys>>()
  const [isLooking, setIsLooking] = useState(true)
  /** Counts the searches, because an older one can end later. */
  const last = useRef(0)

  const find = useCallback(async (): Promise<void> => {
    const search = ++last.current
    const answer = await window.api.hosts.listAgentKeys().catch((error: unknown) => {
      console.error('The window to allow the agent did not open:', error)
      return { ok: false as const, code: errorCodes.engineUnavailable }
    })
    if (search !== last.current) return
    setFound(answer)
    setIsLooking(false)
  }, [])

  useEffect(() => {
    if (ready) void find()
  }, [ready, find])

  const refresh = (): void => {
    if (isLooking) return
    setIsLooking(true)
    void find()
  }
  return { found, isLooking, refresh }
}

function describeFound(
  found: Result<AgentKeys> | undefined,
  isLooking: boolean
): { text: string; isProblem?: boolean } {
  if (!found || isLooking) return { text: 'Asking your SSH agent for its keys…' }
  if (!found.ok) {
    const text =
      found.code === errorCodes.agentNotAllowed
        ? 'You did not allow Thirl to use your SSH agent. Refresh to be asked again.'
        : 'Thirl could not ask your SSH agent. Refresh to try again.'
    return { text, isProblem: true }
  }
  const { isRunning, keys } = found.value
  if (!isRunning) return { text: agentNotRunning, isProblem: true }
  if (keys.length === 0) return { text: agentEmpty, isProblem: true }
  return { text: keys.length === 1 ? '1 key found.' : `${keys.length} keys found.` }
}

/** What the user calls the key, and enough to tell two with the same name apart. */
function nameOf({ comment, type, fingerprint }: AgentKey): string {
  const start = fingerprint.slice(0, 'SHA256:'.length + 8)
  return [comment || 'No name', type.replace(/^ssh-/, ''), `${start}…`].join(', ')
}
