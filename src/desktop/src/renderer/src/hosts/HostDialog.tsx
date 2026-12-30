import { useContext, useId, useState } from 'react'
import {
  longestHostName,
  longestNotes,
  type HostDetails,
  type SavedHost
} from '../../../shared/hosts'
import { errorCodes, type Result } from '../../../shared/result'
import { sessionKinds } from '../../../shared/session'
import { CloseDialog } from '../controls/closeDialog'
import { Dialog } from '../controls/Dialog'
import { PrimaryButton } from '../controls/PrimaryButton'
import { SelectField } from '../controls/SelectField'
import { LineFields } from '../session/LineFields'
import { SerialPortField } from '../session/SerialPortField'
import { useDestination } from '../session/useDestination'
import { kindNames } from '../session/words'
import styles from './HostDialog.module.css'
import { saveProblemOf, type SaveProblem } from './words'

const placeholders = { ssh: 'user@host or user@host:port', telnet: 'host or host:port' }

interface HostDialogProps {
  /** Whether the engine can look for serial ports. */
  ready: boolean
  onSave: (details: HostDetails) => Promise<Result<SavedHost[]>>
  /** What the window has to say. It cannot do so behind the dialog. */
  children: React.ReactNode
  onClose: () => void
}

/** The form for a saved host. */
export function HostDialog({
  ready,
  onSave,
  children,
  onClose
}: HostDialogProps): React.JSX.Element {
  return (
    <Dialog title="Add host" startAt="[data-start]" onClose={onClose}>
      {children}
      <HostForm ready={ready} onSave={onSave} />
    </Dialog>
  )
}

interface HostFormProps {
  ready: boolean
  onSave: HostDialogProps['onSave']
}

function HostForm({ ready, onSave }: HostFormProps): React.JSX.Element {
  const close = useContext(CloseDialog)
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  const input = useDestination({ kind: 'ssh', address: '' })
  const { kind, address, port, line, destination } = input
  const [problem, setProblem] = useState<SaveProblem>()
  const [isSaving, setSaving] = useState(false)
  const id = useId()
  const problemId = problem?.isAboutAddress ? `${id}-problem` : undefined

  const save = async (): Promise<void> => {
    setSaving(true)
    setProblem(undefined)
    try {
      const result = await onSave({ ...destination, name, notes })
      if (result.ok) close()
      else setProblem(saveProblemOf(result.code))
    } catch (error) {
      console.error('The host could not be saved:', error)
      setProblem(saveProblemOf(errorCodes.engineUnavailable))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className={`stack ${styles.form}`}
      onSubmit={(event) => {
        event.preventDefault()
        if (!isSaving) void save()
      }}
    >
      <SelectField
        label="Kind of session"
        value={kind}
        onChange={(event) => input.setKind(sessionKinds[event.target.selectedIndex])}
      >
        {sessionKinds.map((kind) => (
          <option key={kind} value={kind}>
            {kindNames[kind]}
          </option>
        ))}
      </SelectField>
      <label className={styles.field}>
        Name (optional)
        <input
          value={name}
          maxLength={longestHostName}
          autoComplete="off"
          onChange={(event) => setName(event.target.value.replace(/\p{Cc}/gu, ' '))}
        />
      </label>
      {kind === 'serial' ? (
        <>
          <div className={styles.port}>
            <SerialPortField
              hidesLabel={false}
              ready={ready}
              port={port}
              problemId={problemId}
              onPort={input.setPort}
            />
          </div>
          <div>
            <LineFields line={line} onChange={input.setLine} />
          </div>
        </>
      ) : (
        <label className={styles.field}>
          Address
          <input
            data-start
            value={address}
            maxLength={1024}
            aria-invalid={problem?.isAboutAddress}
            aria-describedby={problemId}
            placeholder={placeholders[kind]}
            required
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => input.setAddress(event.target.value)}
          />
        </label>
      )}
      <label className={styles.field}>
        Notes (optional)
        <textarea
          rows={4}
          value={notes}
          maxLength={longestNotes}
          aria-describedby={`${id}-plain`}
          onChange={(event) => setNotes(event.target.value)}
        />
      </label>
      <p id={`${id}-plain`} className={styles.hint}>
        Thirl saves all of this as plain text. Keep passwords out of it.
      </p>
      {problem && (
        <p id={problemId} className={styles.problem} role="alert">
          {problem.text}
        </p>
      )}
      <div className="cluster">
        <PrimaryButton>Save</PrimaryButton>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  )
}
