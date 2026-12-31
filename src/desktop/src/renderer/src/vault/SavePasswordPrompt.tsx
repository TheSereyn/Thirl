import { useRef, useState } from 'react'
import { errorCodes } from '../../../shared/result'
import type { VaultState } from '../../../shared/vault'
import { PrimaryButton } from '../controls/PrimaryButton'
import { Prompt } from '../session/Prompt'
import { MasterPasswordFields } from './MasterPasswordFields'
import { openVault } from './useVault'
import { describeVaultProblem } from './words'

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
  const [isWorking, setWorking] = useState(false)
  const [problem, setProblem] = useState<string>()

  const open = async (): Promise<void> => {
    if (!field.current || isWorking) return
    // Read once and cleared, so that the page keeps no copy.
    const masterPassword = field.current.value
    field.current.form?.reset()
    setWorking(true)
    setProblem(undefined)
    let code: number = errorCodes.engineUnavailable
    try {
      const result = await openVault(vault, masterPassword)
      if (result.ok) return
      code = result.code
    } catch (error) {
      console.error('The vault could not be opened:', error)
    } finally {
      setWorking(false)
    }
    setProblem(describeVaultProblem(code) ?? 'Thirl could not open the vault. Try again.')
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
