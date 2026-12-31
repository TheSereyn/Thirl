import { useContext, useState } from 'react'
import { errorCodes } from '../../../shared/result'
import { CloseDialog } from '../controls/closeDialog'
import type { Change } from './useHosts'
import { saveProblemOf, type SaveProblem } from './words'

interface Save {
  /** Why the last change was not saved. */
  problem: SaveProblem | undefined
  isSaving: boolean
  /** Makes a change, and closes the dialog once it is saved. */
  save: (change: () => Change) => void
}

/** For a dialog that changes the saved hosts. */
export function useSave(): Save {
  const close = useContext(CloseDialog)
  const [problem, setProblem] = useState<SaveProblem>()
  const [isSaving, setSaving] = useState(false)

  const save = async (change: () => Change): Promise<void> => {
    setSaving(true)
    setProblem(undefined)
    try {
      const result = await change()
      if (result.ok) close()
      else setProblem(saveProblemOf(result.code))
    } catch (error) {
      console.error('The hosts could not be saved:', error)
      setProblem(saveProblemOf(errorCodes.engineUnavailable))
    } finally {
      setSaving(false)
    }
  }

  return { problem, isSaving, save: (change) => void save(change) }
}
