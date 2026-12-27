// PROTOTYPE. Three versions of the launch screen, the lock screen, and the vault while working.
import { useLayoutEffect, useRef, useState } from 'react'
import { troubles, type ScreenProps, type Variant } from './vault'
import styles from './vault.module.css'
import { CreateForm, EndingText, endingTitle, Step, UnlockForm } from './vaultForms'

type Page = 'welcome' | 'unlock' | 'create' | 'trouble' | 'restore' | 'ending'

function firstPage({ screen, vault, trouble }: ScreenProps): Page {
  if (screen.kind === 'lock') return 'unlock'
  if (screen.kind === 'ask' && screen.want === 'create') return 'create'
  if (trouble) return 'trouble'
  return vault === 'none' ? 'welcome' : 'unlock'
}

export function VaultScreen(props: ScreenProps & { variant: Variant }): React.JSX.Element {
  const { variant, screen, onCancel } = props
  const Version = { A: VersionA, B: VersionB, C: VersionC }[variant]
  const shown = <Version {...props} />
  if (screen.kind === 'ask') {
    return (
      <AskDialog variant={variant} onCancel={onCancel}>
        {shown}
      </AskDialog>
    )
  }
  return (
    <div className={styles.cover} data-variant={variant} data-kind={screen.kind}>
      {shown}
    </div>
  )
}

function AskDialog(props: {
  variant: Variant
  onCancel: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className={styles.ask}
      data-variant={props.variant}
      aria-label="Vault"
      onCancel={(event) => {
        event.preventDefault()
        props.onCancel()
      }}
    >
      {props.children}
    </dialog>
  )
}

function RestoreText(): React.JSX.Element {
  return (
    <p>
      The system’s file dialog opens here, to choose a backup. How restoring works is a question for
      a later ticket.
    </p>
  )
}

/** A: one column in the middle, with one question at a time. */
function VersionA(props: ScreenProps): React.JSX.Element {
  const { screen, vault, trouble, sessions, onUnlock, onCreate, onSkip, onCancel } = props
  const first = firstPage(props)
  const [page, setPage] = useState(first)
  const isAsking = screen.kind === 'ask'
  const isLock = screen.kind === 'lock'
  const back = isAsking && page === first ? onCancel : () => setPage(first)
  const skip = isLock && sessions > 0 ? () => setPage('ending') : onSkip
  const why = isAsking && screen.why && <p>{screen.why}</p>

  switch (page) {
    case 'welcome':
      return (
        <Step
          key={page}
          title="Welcome to Thirl"
          intro={
            <p>
              A vault keeps the passwords that you save, encrypted with one master password. You can
              connect and save connections without it, and create it later.
            </p>
          }
        >
          <button className={styles.primary} onClick={() => setPage('create')}>
            Create a vault
          </button>
          <button onClick={onSkip}>Continue without a vault</button>
          <button className={styles.link} onClick={() => setPage('restore')}>
            Restore from a backup
          </button>
        </Step>
      )
    case 'unlock':
      return (
        <Step
          key={page}
          title={isLock ? 'Thirl is locked' : 'Unlock your vault'}
          intro={why || (isLock && <p>Your sessions are still running.</p>)}
          onEscape={isAsking ? onCancel : undefined}
        >
          <UnlockForm onUnlock={onUnlock}>
            {isAsking && (
              <button type="button" onClick={onCancel}>
                Cancel
              </button>
            )}
          </UnlockForm>
          {!isAsking && (
            <button className={styles.apart} onClick={skip}>
              Continue without the vault{isLock && sessions > 0 && '…'}
            </button>
          )}
          {screen.kind === 'launch' && (
            <div className="cluster">
              <button className={styles.link} onClick={() => setPage('restore')}>
                Restore from a backup
              </button>
              <button className={styles.link} onClick={() => setPage('create')}>
                Create a new vault
              </button>
            </div>
          )}
        </Step>
      )
    case 'create':
      return (
        <Step key={page} title="Create a vault" intro={why} onEscape={back}>
          <CreateForm guidance="count" hasOld={vault !== 'none'} onCreate={onCreate}>
            <button type="button" onClick={back}>
              {isAsking && page === first ? 'Cancel' : 'Back'}
            </button>
          </CreateForm>
        </Step>
      )
    case 'trouble':
      return (
        <Step
          key={page}
          title={troubles[trouble!].title}
          intro={<p>{troubles[trouble!].text}</p>}
          onEscape={isAsking ? onCancel : undefined}
        >
          <button className={styles.primary} onClick={isAsking ? onCancel : onSkip}>
            {isAsking ? 'Back' : 'Continue without the vault'}
          </button>
          <button onClick={() => setPage('restore')}>Restore from a backup</button>
          <button className={styles.link} onClick={() => setPage('create')}>
            Create a new vault
          </button>
        </Step>
      )
    case 'restore':
      return (
        <Step key={page} title="Restore from a backup" intro={<RestoreText />} onEscape={back}>
          <button onClick={() => setPage(first)}>Back</button>
        </Step>
      )
    case 'ending':
      return (
        <Step
          key={page}
          role="alertdialog"
          title={endingTitle(sessions)}
          intro={<EndingText sessions={sessions} />}
          onEscape={back}
        >
          <div className="cluster">
            <button onClick={back}>Back</button>
            <button className={styles.danger} onClick={onSkip}>
              End {sessions === 1 ? 'it' : 'them'} and continue
            </button>
          </div>
        </Step>
      )
  }
}

/** B: every choice in a list with what it means, and the chosen one beside it. */
function VersionB(props: ScreenProps): React.JSX.Element {
  const { screen, vault, trouble, sessions, onUnlock, onCreate, onSkip, onCancel } = props
  type Choice = 'unlock' | 'create' | 'restore' | 'skip'
  const isLock = screen.kind === 'lock'
  const isAsking = screen.kind === 'ask'
  const problem = !isLock ? trouble : undefined
  const choices: { id: Choice; name: string; text: string }[] = []
  if (isLock || vault !== 'none') {
    choices.push({
      id: 'unlock',
      name: isLock ? 'Unlock' : 'Unlock your vault',
      text: isLock ? 'Back to your sessions, which are still running.' : 'Use your saved passwords.'
    })
  }
  if (!isLock) {
    choices.push(
      {
        id: 'create',
        name: vault === 'none' ? 'Create a vault' : 'Create a new vault',
        text:
          vault === 'none'
            ? 'Save passwords, encrypted with one master password.'
            : 'Start again. The current one is kept as a file.'
      },
      { id: 'restore', name: 'Restore a backup', text: 'Bring back a library and its vault.' }
    )
  }
  choices.push({
    id: 'skip',
    name: isAsking ? 'Back to your sessions' : 'Continue without the vault',
    text: isLock
      ? 'Ends every session.'
      : isAsking
        ? 'Nothing changes.'
        : 'Connect as usual, and type passwords yourself.'
  })
  const [choice, setChoice] = useState<Choice>(
    isAsking ? screen.want : problem ? 'unlock' : choices[0].id
  )
  const why = isAsking && screen.why && <p>{screen.why}</p>
  return (
    <div
      className={styles.split}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && isAsking) onCancel()
      }}
    >
      <nav className={styles.choices} aria-label="Vault">
        <p className={styles.brand}>{isLock ? 'Thirl is locked' : 'Thirl'}</p>
        {choices.map(({ id, name, text }) => (
          <button
            key={id}
            aria-current={id === choice}
            onClick={() => (id === 'skip' && isAsking ? onCancel() : setChoice(id))}
          >
            <strong>{name}</strong>
            <span>{text}</span>
          </button>
        ))}
      </nav>
      <div className={styles.chosen}>
        {choice === 'unlock' &&
          (problem ? (
            <Step
              key="trouble"
              title={troubles[problem].title}
              intro={<p>{troubles[problem].text}</p>}
            >
              <p>Choose how to go on from the list.</p>
            </Step>
          ) : (
            <Step key="unlock" title={isLock ? 'Unlock' : 'Unlock your vault'} intro={why}>
              <UnlockForm onUnlock={onUnlock} />
            </Step>
          ))}
        {choice === 'create' && (
          <Step key="create" title="Create a vault" intro={why}>
            <CreateForm guidance="meter" hasOld={vault !== 'none'} onCreate={onCreate} />
          </Step>
        )}
        {choice === 'restore' && (
          <Step key="restore" title="Restore a backup" intro={<RestoreText />}>
            {null}
          </Step>
        )}
        {choice === 'skip' && (
          <Step
            key="skip"
            title={isLock && sessions > 0 ? endingTitle(sessions) : 'Continue without the vault'}
            intro={
              isLock && sessions > 0 ? (
                <EndingText sessions={sessions} />
              ) : (
                <p>
                  Your saved connections are there, and Thirl asks for a password when a host wants
                  one. You can unlock or create a vault at any time.
                </p>
              )
            }
          >
            <button
              className={isLock && sessions > 0 ? styles.danger : styles.primary}
              onClick={onSkip}
            >
              {isLock && sessions > 0
                ? `End ${sessions === 1 ? 'it' : 'them'} and continue`
                : 'Continue'}
            </button>
          </Step>
        )}
      </div>
    </div>
  )
}

/** C: a sheet at the side, where the settings are. At launch the window already shows behind it. */
function VersionC(props: ScreenProps): React.JSX.Element {
  const { screen, vault, trouble, sessions, onUnlock, onCreate, onSkip, onCancel } = props
  const isLock = screen.kind === 'lock'
  const isAsking = screen.kind === 'ask'
  const problem = !isLock ? trouble : undefined
  const canUnlock = isLock || (vault !== 'none' && !problem)
  const [isCreating, setCreating] = useState(isAsking && screen.want === 'create')
  const [isEnding, setEnding] = useState(false)
  const why = isAsking && screen.why && <p>{screen.why}</p>
  const isPlainCreate = !canUnlock && !problem

  if (isEnding) {
    return (
      <Step
        key="ending"
        role="alertdialog"
        title={endingTitle(sessions)}
        intro={<EndingText sessions={sessions} />}
        onEscape={() => setEnding(false)}
      >
        <button onClick={() => setEnding(false)}>Back</button>
        <button className={styles.danger} onClick={onSkip}>
          End {sessions === 1 ? 'it' : 'them'} and continue
        </button>
      </Step>
    )
  }
  return (
    <Step
      key={isCreating ? 'create' : 'start'}
      title={
        isLock
          ? 'Locked'
          : problem
            ? troubles[problem].title
            : isCreating || isPlainCreate
              ? 'Create a vault'
              : 'Vault'
      }
      intro={problem ? <p>{troubles[problem].text}</p> : why}
      onEscape={isAsking ? onCancel : undefined}
    >
      {canUnlock && !isCreating && <UnlockForm onUnlock={onUnlock} />}
      {(isCreating || isPlainCreate) && (
        <CreateForm guidance="plain" hasOld={vault !== 'none'} onCreate={onCreate} />
      )}
      <div className={styles.foot}>
        <button
          onClick={() =>
            isAsking ? onCancel() : isLock && sessions > 0 ? setEnding(true) : onSkip()
          }
        >
          {isAsking ? 'Cancel' : isLock ? 'Continue without the vault…' : 'Not now'}
        </button>
        {!isLock && !isCreating && !isPlainCreate && (
          <button className={styles.link} onClick={() => setCreating(true)}>
            Create a new vault
          </button>
        )}
        {isCreating && !isAsking && (
          <button className={styles.link} onClick={() => setCreating(false)}>
            Back
          </button>
        )}
        {!isLock && !isAsking && (
          <button className={styles.link} onClick={() => alert('Restoring is a later ticket.')}>
            Restore from a backup
          </button>
        )}
      </div>
    </Step>
  )
}
