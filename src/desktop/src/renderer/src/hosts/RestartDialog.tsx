import { useContext } from 'react'
import { CloseDialog } from '../controls/closeDialog'
import { Dialog } from '../controls/Dialog'
import { PrimaryButton } from '../controls/PrimaryButton'

interface RestartDialogProps {
  /** What the list calls the host. */
  name: string
  /** How many open sessions use its earlier details. */
  sessions: number
  onRestart: () => void
  /** What the window has to say. It cannot do so behind the dialog. */
  children: React.ReactNode
  onClose: () => void
}

/** Asks what to do with the open sessions of a host after a change that only a new session can use. */
export function RestartDialog(props: RestartDialogProps): React.JSX.Element {
  const { name, sessions, children, onClose } = props
  const what = sessions === 1 ? 'the session' : `${sessions} sessions`
  return (
    <Dialog title={`Restart ${what} with ${name}?`} startAt="form button" onClose={onClose}>
      {children}
      <RestartForm {...props} />
    </Dialog>
  )
}

function RestartForm({ sessions, onRestart }: RestartDialogProps): React.JSX.Element {
  const close = useContext(CloseDialog)
  const isOne = sessions === 1

  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <p>
        {isOne
          ? 'The host is saved, but its open session still uses the earlier details.'
          : `The host is saved, but its ${sessions} open sessions still use the earlier details.`}
      </p>
      <p>
        {isOne
          ? 'Restarting it ends what is running there, and connects and signs in again with the new details.'
          : 'Restarting them ends what is running there, and connects and signs in again with the new details.'}
      </p>
      <p>If you keep {isOne ? 'it' : 'them'}, the changes apply the next time you open the host.</p>
      <div className="cluster">
        <PrimaryButton>Keep current {isOne ? 'session' : 'sessions'}</PrimaryButton>
        <button
          type="button"
          onClick={() => {
            close()
            onRestart()
          }}
        >
          Restart {isOne ? 'session' : `${sessions} sessions`}
        </button>
      </div>
    </form>
  )
}
