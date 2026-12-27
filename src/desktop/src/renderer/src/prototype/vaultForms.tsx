// PROTOTYPE. The forms that the three versions of the password screens share.
import { useEffect, useId, useRef, useState } from 'react'
import { PrimaryButton } from '../controls/PrimaryButton'
import styles from './vault.module.css'
import { shortest, useCreate, useUnlock } from './vault'

/** A step with a title. Gives the focus to its first field, or else to itself, so that it is read out. */
export function Step(props: {
  title: string
  intro?: React.ReactNode
  role?: 'dialog' | 'alertdialog' | 'group'
  onEscape?: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const { title, intro, role = 'dialog', onEscape, children } = props
  const step = useRef<HTMLElement>(null)
  const id = useId()
  useEffect(() => {
    const field = step.current?.querySelector<HTMLElement>('input[type=password]')
    ;(field ?? step.current)?.focus()
  }, [])
  return (
    <section
      ref={step}
      className={`stack ${styles.step}`}
      role={role}
      aria-labelledby={`${id}-title`}
      aria-describedby={intro ? `${id}-intro` : undefined}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !onEscape) return
        event.preventDefault()
        event.stopPropagation()
        onEscape()
      }}
    >
      <h2 id={`${id}-title`} className={styles.title}>
        {title}
      </h2>
      {intro && (
        <div id={`${id}-intro`} className="stack">
          {intro}
        </div>
      )}
      {children}
    </section>
  )
}

function PasswordField(props: {
  label: string
  field: React.RefObject<HTMLInputElement | null>
  isShown?: boolean
  onShow?: () => void
  hint?: React.ReactNode
  error?: React.ReactNode
  onInput?: () => void
}): React.JSX.Element {
  const { label, field, isShown, onShow, hint, error, onInput } = props
  const [hasCaps, setCaps] = useState(false)
  const id = useId()
  const watch = (event: React.KeyboardEvent): void => setCaps(event.getModifierState('CapsLock'))
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.entry}>
        <input
          ref={field}
          id={id}
          type={isShown ? 'text' : 'password'}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`${id}-hint`}
          aria-invalid={error ? true : undefined}
          onInput={onInput}
          onKeyDown={watch}
          onKeyUp={watch}
        />
        {onShow && (
          <button type="button" aria-pressed={isShown} onClick={onShow}>
            Show
          </button>
        )}
      </div>
      <div id={`${id}-hint`} className={styles.hint}>
        {hint}
        {hasCaps && <p>Caps Lock is on.</p>}
      </div>
      {error}
    </div>
  )
}

export function UnlockForm(props: {
  onUnlock: () => void
  children?: React.ReactNode
}): React.JSX.Element {
  const { onUnlock, children } = props
  const { field, isBusy, wrong, submit } = useUnlock(onUnlock)
  const [isShown, setShown] = useState(false)
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <PasswordField
        label="Master password"
        field={field}
        isShown={isShown}
        onShow={() => setShown(!isShown)}
        error={
          wrong > 0 &&
          !isBusy && (
            <p key={wrong} role="alert" className={styles.error}>
              That is not the master password.
              {wrong > 2 && ' Thirl cannot recover it, but you can go on without the vault.'}
            </p>
          )
        }
      />
      <div className="cluster">
        <PrimaryButton>{isBusy ? 'Unlocking…' : 'Unlock'}</PrimaryButton>
        {children}
      </div>
      <p className="visually-hidden" role="status">
        {isBusy && 'Unlocking'}
      </p>
    </form>
  )
}

export type Guidance = 'count' | 'meter' | 'plain'

export function CreateForm(props: {
  guidance: Guidance
  hasOld: boolean
  /** Another word for the button, when a master password changes. */
  submit?: string
  onCreate: (hasBackup: boolean) => void
  children?: React.ReactNode
}): React.JSX.Element {
  const { guidance, hasOld, submit: verb, onCreate, children } = props
  const [hasBackup, setBackup] = useState(true)
  const [isShown, setShown] = useState(false)
  const { first, second, length, problem, isBusy, typed, submit } = useCreate(() =>
    onCreate(hasBackup)
  )
  const error = (at: 'first' | 'second'): React.ReactNode =>
    problem?.at === at && (
      <p key={problem.count} role="alert" className={styles.error}>
        {problem.text}
      </p>
    )
  const missing = shortest - length
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <PasswordField
        label={verb ? 'New master password' : 'Master password'}
        field={first}
        isShown={isShown}
        onShow={() => setShown(!isShown)}
        onInput={typed}
        error={error('first')}
        hint={
          <>
            <p>At least {shortest} characters. Four or more unrelated words work well.</p>
            {guidance === 'count' && length > 0 && (
              <p>{missing > 0 ? `${missing} more to go.` : 'Long enough.'}</p>
            )}
            {guidance === 'meter' && <Meter length={length} />}
          </>
        }
      />
      <PasswordField
        label="Type it again"
        field={second}
        isShown={isShown}
        onInput={typed}
        error={error('second')}
      />
      <p className={styles.warning}>
        <strong>Nobody can recover this password.</strong> If you forget it, the passwords in the
        vault are gone, and backups made with it stay closed too.
      </p>
      {hasOld && (
        <p className={styles.hint}>
          Your current vault stays on this computer under another name. Thirl no longer uses it.
        </p>
      )}
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={hasBackup}
          onChange={(event) => setBackup(event.target.checked)}
        />
        Save {verb ? 'a new backup' : 'a backup'} afterwards
      </label>
      <div className="cluster">
        <PrimaryButton>{verb ?? (isBusy ? 'Creating…' : 'Create vault')}</PrimaryButton>
        {children}
      </div>
      <p className="visually-hidden" role="status">
        {isBusy && 'Creating the vault'}
      </p>
    </form>
  )
}

/** Judges length alone, because a real judgement needs a list of common passwords. */
function Meter({ length }: { length: number }): React.JSX.Element {
  const level = length === 0 ? 0 : length < shortest ? 1 : length < 20 ? 2 : 3
  const word = ['Nothing typed yet', 'Too short', 'Good', 'Strong'][level]
  return (
    <p className={styles.meter} data-level={level}>
      <span aria-hidden className={styles.bars}>
        <i />
        <i />
        <i />
      </span>
      {word}
    </p>
  )
}

export function endingTitle(sessions: number): string {
  return `End ${sessions === 1 ? '1 session' : `${sessions} sessions`}?`
}

export function EndingText({ sessions }: { sessions: number }): React.JSX.Element {
  return (
    <p>
      Continuing without the vault ends{' '}
      {sessions === 1 ? 'the session' : `all ${sessions} sessions`} behind this screen and closes
      every session tab, with everything printed there. Connections that you are editing stay open.
    </p>
  )
}
