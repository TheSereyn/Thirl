import { useState } from 'react'
import { errorCodes, type Result } from '../../../shared/result'
import { describeVaultProblem } from './words'

export interface VaultChange {
  /** Why the last change was not made. */
  problem: string | undefined
  isWorking: boolean
  /** Makes a change. Only one can go on at a time. */
  run: (change: () => Promise<Result<unknown>>) => Promise<Result<unknown>>
  /** The problem does not matter any more. */
  dismiss: () => void
}

/**
 * For a form that changes the vault.
 *
 * @param otherwise What to say when nothing better is known.
 * @param more What to say for codes that are not about the vault itself.
 */
export function useVaultChange(
  otherwise: string,
  more: Partial<Record<number, string>> = {}
): VaultChange {
  const [problem, setProblem] = useState<string>()
  const [isWorking, setWorking] = useState(false)

  const run = async (change: () => Promise<Result<unknown>>): Promise<Result<unknown>> => {
    setWorking(true)
    setProblem(undefined)
    let result: Result<unknown> = { ok: false, code: errorCodes.engineUnavailable }
    try {
      result = await change()
    } catch (error) {
      console.error('The vault could not be changed:', error)
    } finally {
      setWorking(false)
    }
    if (!result.ok) {
      setProblem(more[result.code] ?? describeVaultProblem(result.code) ?? otherwise)
    }
    return result
  }

  return { problem, isWorking, run, dismiss: () => setProblem(undefined) }
}
