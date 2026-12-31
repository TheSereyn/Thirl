import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { VaultState } from '../../../shared/vault'
import { errorCodes } from '../../../shared/result'
import type { Change } from '../hosts/useHosts'
import { useVault } from './useVault'
import { describeTypedProblem } from './words'

interface TypedPassword {
  /** Set while the user has to make or unlock the vault before the password can be saved. */
  asks: VaultState | undefined
  /** That the password was not saved, and why. */
  notice: string | undefined
  /** The user would rather not save it. */
  giveUp: () => void
  dismiss: () => void
}

interface TypedPasswordOptions {
  /** The step of the session at which the host accepted a password that the user wants to save. */
  step: number | undefined
  /** Saves it. */
  onSave: () => Change
  /** Lets the engine forget it. */
  onForget: () => void
  /** Tells a screen reader something. */
  say: (text: string) => void
}

/** Saves the password that the user typed at a sign-in, once the host has accepted it and the vault is open. */
export function useTypedPassword(options: TypedPasswordOptions): TypedPassword {
  const { step, onSave, onForget, say } = options
  /** What became of it. The notice goes away with the next step of the session. */
  const [outcome, setOutcome] = useState<{ step: number; notice?: string }>()
  const isPending = step !== undefined && outcome?.step !== step
  const { state, refresh } = useVault(isPending)
  const isSaving = useRef(false)

  const finish = (notice?: string): void => {
    if (step === undefined) return
    setOutcome({ step, notice })
    say(notice ?? 'Saved the password.')
  }

  const save = useEffectEvent((): Change | undefined => {
    if (isSaving.current) return
    isSaving.current = true
    return onSave().catch((error) => {
      console.error('The password could not be saved:', error)
      return { ok: false, code: errorCodes.engineUnavailable }
    })
  })

  const take = useEffectEvent((result: Awaited<Change>): void => {
    isSaving.current = false
    if (result.ok) return finish()
    const { code } = result
    // It was closed just now, so the user is asked after all.
    if (code === errorCodes.vaultClosed || code === errorCodes.vaultMissing) return refresh()
    onForget()
    finish(`The password was not saved. ${describeTypedProblem(code)}`)
  })

  // A vault that cannot be used is tried as well, because the engine then says why not.
  const hasToAsk = state === 'none' || state === 'closed'
  const canTry = isPending && state !== undefined && !hasToAsk
  useEffect(() => {
    if (canTry) void save()?.then(take)
  }, [canTry])

  return {
    asks: isPending && hasToAsk ? state : undefined,
    notice: outcome?.step === step ? outcome?.notice : undefined,
    giveUp: () => {
      onForget()
      finish('The password was not saved. Thirl asks for it again the next time.')
    },
    dismiss: () => setOutcome((last) => last && { step: last.step })
  }
}
