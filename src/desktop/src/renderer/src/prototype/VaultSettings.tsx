// PROTOTYPE. The part of the settings that is about the vault and locking.
import { useId, useState } from 'react'
import type { VaultState } from './vault'
import styles from './vault.module.css'
import { CreateForm } from './vaultForms'

export interface LockSettings {
  showsLaunch: boolean
  lockAfter: string
  locksWithSystem: boolean
}

export function VaultSettings(props: {
  vault: VaultState
  settings: LockSettings
  onChange: (changes: Partial<LockSettings>) => void
  onAsk: (want: 'unlock' | 'create') => void
}): React.JSX.Element {
  const { vault, settings, onChange, onAsk } = props
  const [isChanging, setChanging] = useState(false)
  const [isChanged, setChanged] = useState(false)
  const id = useId()
  const isOpen = vault === 'open'
  return (
    <section className="stack" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>Vault and locking</h3>
      <div className="cluster">
        <span>
          {{ open: 'Unlocked.', closed: 'Not unlocked.', none: 'You have no vault.' }[vault]}
        </span>
        {isOpen ? (
          <button onClick={() => setChanging(!isChanging)} aria-expanded={isChanging}>
            Change master password
          </button>
        ) : (
          <button onClick={() => onAsk(vault === 'none' ? 'create' : 'unlock')}>
            {vault === 'none' ? 'Create a vault' : 'Unlock vault'}
          </button>
        )}
      </div>
      {isChanged && <p role="status">The master password has changed.</p>}
      {isOpen && isChanging && (
        <div className={`stack ${styles.inset}`}>
          <label className={styles.field}>
            Current master password
            <input type="password" autoFocus />
          </label>
          <CreateForm
            guidance="count"
            hasOld={false}
            submit="Change"
            onCreate={() => {
              setChanging(false)
              setChanged(true)
            }}
          >
            <button type="button" onClick={() => setChanging(false)}>
              Cancel
            </button>
          </CreateForm>
          <p className={styles.hint}>Older backups still open with the old master password.</p>
        </div>
      )}
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={settings.showsLaunch}
          onChange={(event) => onChange({ showsLaunch: event.target.checked })}
        />
        Ask for the master password when Thirl starts
      </label>
      <label className="cluster">
        Lock after
        <select
          value={settings.lockAfter}
          aria-describedby={`${id}-idle`}
          onChange={(event) => onChange({ lockAfter: event.target.value })}
        >
          {['1 minute', '5 minutes', '15 minutes', '30 minutes', '60 minutes', 'Never'].map(
            (time) => (
              <option key={time}>{time}</option>
            )
          )}
        </select>
      </label>
      <p id={`${id}-idle`} className={styles.hint}>
        Without input anywhere on the computer.{' '}
        {!isOpen && 'Thirl locks only while the vault is unlocked, so this is off now.'}
      </p>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={settings.locksWithSystem}
          onChange={(event) => onChange({ locksWithSystem: event.target.checked })}
        />
        Lock when the screen locks or the computer sleeps
      </label>
    </section>
  )
}
