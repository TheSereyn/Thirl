import { useContext, useState } from 'react'
import { errorCodes, type Result } from '../../../shared/result'
import { CloseDialog } from '../controls/closeDialog'
import { saveProblemOf, type SaveProblem } from './words'

interface Save {
  /** Why the last change was not saved. */
  problem: SaveProblem | undefined
  isSaving: boolean
  /** Makes a change, and closes the dialog, if it is in one, once it is saved, unless it stays for more. */
  save: (change: () => Promise<Result<unknown>>, options?: { stays: boolean }) => void
}

/** For a dialog, or a part of a tab, that changes the saved hosts. */
export function useSave(): Save {
  const close = useContext(CloseDialog)
  const [problem, setProblem] = useState<SaveProblem>()
  const [isSaving, setSaving] = useState(false)

  const save = async (
    change: () => Promise<Result<unknown>>,
    { stays } = { stays: false }
  ): Promise<void> => {
    setSaving(true)
    setProblem(undefined)
    try {
      const result = await change()
      if (!result.ok) setProblem(saveProblemOf(result.code))
      else if (!stays) close()
    } catch (error) {
      console.error('The hosts could not be saved:', error)
      setProblem(saveProblemOf(errorCodes.engineUnavailable))
    } finally {
      setSaving(false)
    }
  }

  return { problem, isSaving, save: (change, options) => void save(change, options) }
}
