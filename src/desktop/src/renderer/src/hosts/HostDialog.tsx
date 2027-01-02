import { useContext, useEffect, useId, useRef, useState } from 'react'
import {
  longestHostName,
  longestNotes,
  type HostDetails,
  type SavedHost
} from '../../../shared/hosts'
import type { Result } from '../../../shared/result'
import { sessionKinds, type Destination } from '../../../shared/session'
import type { NewPassword } from '../../../shared/vault'
import { CloseDialog } from '../controls/closeDialog'
import { Dialog } from '../controls/Dialog'
import { PrimaryButton } from '../controls/PrimaryButton'
import { SelectField } from '../controls/SelectField'
import { LineFields } from '../session/LineFields'
import { SerialPortField } from '../session/SerialPortField'
import { useDestination } from '../session/useDestination'
import { kindNames } from '../session/words'
import { openVault, useVault } from '../vault/useVault'
import styles from './HostDialog.module.css'
import { AgentField } from './AgentField'
import { KeyFileField } from './KeyFileField'
import { OlderAlgorithmsField } from './OlderAlgorithmsField'
import { PasswordFields, type PasswordChoice } from './PasswordFields'
import { PlaceField } from './PlaceField'
import { existingFolderId, type FolderPlace } from './tree'
import type { Change } from './useHosts'
import { useSave } from './useSave'
import type { SaveProblem } from './words'

/** Where PasswordFields says what is wrong. */
const passwordFields: SaveProblem['field'][] = ['masterPassword', 'passwordName', 'savedPassword']

const placeholders = { ssh: 'user@host or user@host:port', telnet: 'host or host:port' }

const signIns = ['password', 'key', 'agent'] as const
type SignIn = (typeof signIns)[number]
const signInNames: Record<SignIn, string> = {
  password: 'Password',
  key: 'Key file',
  agent: 'SSH agent'
}

interface HostDialogProps {
  /** The one to change. Without it, the form is for a new one. */
  host?: SavedHost
  /** The session that a new host is for. */
  session?: Destination
  /** Every folder, to choose from. */
  folders: FolderPlace[]
  /** The id of the folder for a new host. */
  folderId?: string
  /** Whether the engine can look for serial ports. */
  ready: boolean
  /** Gets a password to save for it, when the user typed one. The vault is open then. */
  onSave: (details: HostDetails, newPassword?: NewPassword) => Change
  /** What the window has to say. It cannot do so behind the dialog. */
  children: React.ReactNode
  onClose: () => void
}

/** The form for a saved host. */
export function HostDialog(props: HostDialogProps): React.JSX.Element {
  const { host, session, children, onClose } = props
  const title = host ? 'Edit host' : session ? 'Save host' : 'Add host'
  return (
    <Dialog title={title} startAt="[data-start]" onClose={onClose}>
      {children}
      <HostForm {...props} />
    </Dialog>
  )
}

function HostForm(props: HostDialogProps): React.JSX.Element {
  const { host, session, folders, ready, onSave } = props
  const close = useContext(CloseDialog)
  const [name, setName] = useState(host?.name ?? '')
  const [notes, setNotes] = useState(host?.notes ?? '')
  const [wanted, setWanted] = useState(host ? host.folderId : props.folderId)
  const folderId = existingFolderId(folders, wanted)
  const start = host ?? session ?? { kind: 'ssh', address: '' }
  const input = useDestination(start)
  const [allowsOlder, setAllowsOlder] = useState(start.allowsOlderAlgorithms ?? false)
  const [signsInWith, setSignsInWith] = useState<SignIn>(
    start.agent ? 'agent' : start.keyFile ? 'key' : 'password'
  )
  const [agent, setAgent] = useState(start.agent ?? {})
  const [keyFile, setKeyFile] = useState(start.keyFile)
  /** How often the user tried to save without a key file, since they last changed that. */
  const [misses, setMisses] = useState(0)
  const { kind, address, port, line, destination } = input
  const usesKey = kind === 'ssh' && signsInWith === 'key'
  const usesAgent = kind === 'ssh' && signsInWith === 'agent'
  const usesPassword = kind === 'ssh' && signsInWith === 'password'
  const { problem, isSaving, save } = useSave()
  const id = useId()
  const isAddressWrong = problem?.field === 'address'
  const problemId = isAddressWrong ? `${id}-problem` : undefined
  const [choice, setChoice] = useState<PasswordChoice>(host?.passwordId ? 'saved' : 'ask')
  const [chosenId, setChosenId] = useState('')
  const vault = useVault(ready)
  // The names are in the vault too.
  const hasToUnlock = usesPassword && choice === 'existing' && vault.state === 'closed'
  const password = useRef<HTMLInputElement>(null)
  const passwordName = useRef<HTMLInputElement>(null)
  const masterPassword = useRef<HTMLInputElement>(null)
  const form = useRef<HTMLFormElement>(null)

  // To what the user has to correct, which can be out of sight.
  useEffect(() => {
    if (problem || misses > 0)
      form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus()
  }, [problem, misses])

  const change = async (): Change => {
    const details = {
      ...destination,
      name,
      notes,
      ...(folderId && { folderId }),
      ...(kind === 'ssh' && allowsOlder && { allowsOlderAlgorithms: true })
    }
    if (usesKey) return onSave({ ...details, keyFile })
    if (usesAgent) return onSave({ ...details, agent })
    if (!usesPassword || choice === 'ask') return onSave(details)
    if (choice === 'saved') return onSave({ ...details, passwordId: host?.passwordId })
    if (choice === 'existing') return onSave({ ...details, passwordId: chosenId })
    const called = passwordName.current?.value.trim()
    const newPassword = { text: password.current?.value ?? '', ...(called && { name: called }) }
    const opened = await unlock()
    const saved = opened.ok ? await onSave(details, newPassword) : opened
    if (!saved.ok) vault.refresh()
    return saved
  }

  const unlock = (): Promise<Result<void>> =>
    openVault(vault.state, masterPassword.current?.value ?? '')

  const isInPassword = !!problem?.field && passwordFields.includes(problem.field)
  const reason = problem && !isInPassword && (
    <p id={problemId} className={styles.problem} role="alert">
      {problem.text}
    </p>
  )

  return (
    <form
      ref={form}
      className={`stack ${styles.form}`}
      onSubmit={(event) => {
        event.preventDefault()
        if (isSaving) return
        if (usesKey && !keyFile) return setMisses(misses + 1)
        if (hasToUnlock) save(unlock, { stays: true })
        else save(change)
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
          data-start={!!session || kind === 'serial' || undefined}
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
            aria-invalid={isAddressWrong}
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
      {isAddressWrong && reason}
      {kind === 'ssh' && (
        <SelectField
          label="Sign in with"
          value={signsInWith}
          onChange={(event) => {
            setSignsInWith(signIns[event.target.selectedIndex])
            setMisses(0)
          }}
        >
          {signIns.map((signIn) => (
            <option key={signIn} value={signIn}>
              {signInNames[signIn]}
            </option>
          ))}
        </SelectField>
      )}
      {usesKey && (
        <KeyFileField
          path={keyFile}
          isMissing={misses > 0}
          onPath={(path) => {
            setKeyFile(path)
            setMisses(0)
          }}
        />
      )}
      {usesAgent && <AgentField ready={ready} choice={agent} onChoice={setAgent} />}
      {usesPassword && (
        <PasswordFields
          choice={choice}
          onChoice={setChoice}
          hasSaved={host?.passwordId !== undefined}
          vault={vault.state}
          passwords={vault.passwords}
          chosenId={chosenId}
          onChosenId={setChosenId}
          password={password}
          passwordName={passwordName}
          masterPassword={masterPassword}
          problem={isInPassword ? problem : undefined}
          isWorking={isSaving}
        />
      )}
      {kind === 'ssh' && <OlderAlgorithmsField isOn={allowsOlder} onChange={setAllowsOlder} />}
      {folders.length > 0 && (
        <PlaceField
          label="Folder"
          top="None"
          folders={folders}
          folderId={folderId}
          onChange={setWanted}
        />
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
        Thirl saves notes as plain text. Keep passwords out of them.
      </p>
      {!isAddressWrong && reason}
      <div className="cluster">
        <PrimaryButton>{hasToUnlock ? 'Unlock' : 'Save'}</PrimaryButton>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  )
}
