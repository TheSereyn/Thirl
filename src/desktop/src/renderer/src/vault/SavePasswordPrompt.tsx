import { useRef } from 'react'
import type { VaultState } from '../../../shared/vault'
import { PrimaryButton } from '../controls/PrimaryButton'
import { Prompt } from '../session/Prompt'
import { MasterPasswordFields } from './MasterPasswordFields'
import { openVault } from './useVault'
import { useVaultChange } from './useVaultChange'

interface SavePasswordPromptProps {
  address: string
  vault: VaultState
  /** The session had a shell, and dropped. See Prompt. */
  afterDrop: boolean
  /** The vault did not open. Another running copy of Thirl can have changed it. */
  onRefused: () => void
  onGiveUp: () => void
}

/**
 * Asks for the master password, to save the password that a host has just accepted. It lies over the terminal, whose
 * session goes on, and goes away once the vault is open.
 */
export function SavePasswordPrompt(props: SavePasswordPromptProps): React.JSX.Element {
  const { address, vault, afterDrop, onRefused, onGiveUp } = props
  const field = useRef<HTMLInputElement>(null)
  const { problem, isWorking, run } = useVaultChange('Thirl could not open the vault. Try again.')

  const open = async (): Promise<void> => {
    if (!field.current || isWorking) return
    // Read once and cleared, so that the page keeps no copy.
    const masterPassword = field.current.value
    field.current.form?.reset()
    const result = await run(() => openVault(vault, masterPassword))
    if (result.ok) return
    field.current?.focus()
    onRefused()
  }

  return (
    <Prompt
      title="Save the password?"
      field={field}
      // Whoever got it wrong was answering, and not typing for a shell.
      afterDrop={afterDrop && !problem}
      actions={
        <>
          <PrimaryButton>{vault === 'none' ? 'Save' : 'Unlock and save'}</PrimaryButton>
          <button type="button" onClick={onGiveUp}>
            Don’t save
          </button>
        </>
      }
      onSubmit={() => void open()}
      onCancel={onGiveUp}
    >
      <p>You are signed in to {address}. The password is not saved yet.</p>
      <MasterPasswordFields
        vault={vault}
        why="Thirl needs your master password to save it."
        masterPassword={field}
        problem={problem}
        isWorking={isWorking}
      />
    </Prompt>
  )
}
