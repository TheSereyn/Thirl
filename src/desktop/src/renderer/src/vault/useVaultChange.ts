import { useState } from 'react'
import { errorCodes, type Result } from '../../../shared/result'
import { describeVaultProblem } from './words'

interface VaultChange {
  /** Why the last change was not made. */
  problem: string | undefined
  isWorking: boolean
  /** Makes a change. Returns whether it was made. Only one goes on at a time. */
  run: (change: () => Promise<Result<unknown>>) => Promise<boolean>
}

/**
 * For a form that changes the vault.
 *
 * @param otherwise What to say when nothing better is known.
 */
export function useVaultChange(otherwise: string): VaultChange {
  const [problem, setProblem] = useState<string>()
  const [isWorking, setWorking] = useState(false)

  const run = async (change: () => Promise<Result<unknown>>): Promise<boolean> => {
    if (isWorking) return false
    setWorking(true)
    setProblem(undefined)
    let code: number = errorCodes.engineUnavailable
    try {
      const result = await change()
      if (result.ok) return true
      code = result.code
    } catch (error) {
      console.error('The vault could not be changed:', error)
    } finally {
      setWorking(false)
    }
    setProblem(describeVaultProblem(code) ?? otherwise)
    return false
  }

  return { problem, isWorking, run }
}
