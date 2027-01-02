import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { SavedHost } from '../../../shared/hosts'
import { errorCodes } from '../../../shared/result'
import type { RefusedPassword, SavedPasswordProblem } from '../../../shared/session'
import type { VaultState } from '../../../shared/vault'
import type { Change } from '../hosts/useHosts'
import { usesEarlierDetails, type SessionView } from '../session/sessionView'
import type { SessionControl } from '../session/useSession'
import type { SaveChoice, SaveOffer } from './SaveBox'
import { useVault } from './useVault'
import { describeTypedProblem } from './words'

interface TypedPassword {
  /** What to offer for the answer to a question of the host. Undefined when it cannot be saved. */
  offer: (question: Question) => SaveOffer | undefined
  /** The user answered it. Without an offer, what they wanted before still counts. */
  onAnswer: (question: Question, save: SaveChoice) => void
  /** Set while the user has to make or unlock the vault before the password can be saved. */
  asks: VaultState | undefined
  /** Looks again how the vault is. */
  refresh: () => void
  /** That the password was not saved, and why. */
  notice: string | undefined
  /** The user would rather not save it. */
  giveUp: () => void
  dismiss: () => void
}

interface Question {
  again: boolean
  savedPassword?: SavedPasswordProblem
  refusedPassword?: RefusedPassword
}

/** What the user wants with the password that they typed. Each time has an object of its own. */
interface Wish {
  /** To put it in the place of the refused one. */
  forAll: boolean
}

interface TypedPasswordOptions {
  view: SessionView
  /** The host of the session, as it is saved now. */
  saved: SavedHost | undefined
  /** How many saved hosts have the same saved password, with this one. */
  sharing: number
  session: Pick<SessionControl, 'saveTypedPassword' | 'forgetTypedPassword'>
  /** Shows the saved hosts after a change. */
  onHosts: (change: Change) => Change
  /** Tells a screen reader something. */
  say: (text: string) => void
}

const notSaved = 'The password was not saved.'

/** Saves the password that the user typed at a sign-in, once the host has accepted it and the vault is open. */
export function useTypedPassword(options: TypedPasswordOptions): TypedPassword {
  const { view, saved, sharing, session, onHosts, say } = options
  const { status, hadShell } = view
  /** Set while the user wants to save what they typed. */
  const [wish, setWish] = useState<Wish>()
  const [wasOffered, setWasOffered] = useState(false)
  const [notice, setNotice] = useState<string>()

  const isAccepted = status?.state === 'connected' && status.canSavePassword === true
  const isPending = !!wish && isAccepted && !!saved
  const { state, refresh } = useVault(isPending)
  /** The one that is being saved. */
  const saving = useRef<Wish>(undefined)

  // The session went on or ended without a chance to save it. One that the host never accepted needs no words.
  const isOver = !status || status.state === 'ended'
  if (wish && (isOver || (status.state === 'connected' && !isPending))) {
    setWish(undefined)
    if (hadShell || !isOver) setNotice(notSaved)
  }

  useEffect(() => {
    if (notice) say(notice)
  }, [notice, say])

  const isOrphan = isAccepted && !saved
  const forget = useEffectEvent(session.forgetTypedPassword)
  useEffect(() => {
    if (isOrphan) forget()
  }, [isOrphan])

  const save = useEffectEvent((wanted: Wish): Change | undefined => {
    if (saving.current === wanted || !saved) return
    saving.current = wanted
    return onHosts(session.saveTypedPassword(saved.id, wanted.forAll)).catch((error) => {
      console.error('The password could not be saved:', error)
      return { ok: false, code: errorCodes.engineUnavailable }
    })
  })

  const take = useEffectEvent(async (wanted: Wish, result: Awaited<Change>): Promise<void> => {
    if (!result.ok) {
      // It can have been closed just now. Then the user is asked after all.
      const now = await window.api.vault.read()
      if (now.ok && (now.value === 'none' || now.value === 'closed')) {
        saving.current = undefined
        return refresh()
      }
    }
    // The user can have typed another one in the meantime.
    if (wish === wanted) {
      setWish(undefined)
      if (!result.ok) session.forgetTypedPassword()
    }
    if (result.ok) say('Saved the password.')
    else setNotice(`${notSaved} ${describeTypedProblem(result.code)}`)
  })

  // A vault that cannot be used is tried as well, because the engine then says why not.
  const hasToAsk = state === 'none' || state === 'closed'
  const canTry = isPending && state !== undefined && !hasToAsk
  useEffect(() => {
    if (canTry) void save(wish)?.then((result) => take(wish, result))
  }, [canTry, wish])

  const offer = (question: Question): SaveOffer | undefined => {
    const { again, savedPassword, refusedPassword } = question
    // A host has one way to sign in, and the password would take the place of the key file or the agent.
    if (!saved || saved.keyFile || saved.agent || usesEarlierDetails(view, saved)) return undefined
    const start = again && wish ? (wish.forAll ? 'all' : 'host') : 'none'
    if (refusedPassword && saved.passwordId === refusedPassword.id) {
      return { start, refused: { name: refusedPassword.name, hosts: sharing } }
    }
    const canSave = !saved.passwordId || savedPassword === 'missing' || (again && wasOffered)
    return canSave ? { start: start === 'all' ? 'none' : start } : undefined
  }

  return {
    offer,
    onAnswer: (question, save) => {
      if (!offer(question)) return
      setWasOffered(true)
      setWish(save === 'none' ? undefined : { forAll: save === 'all' })
      setNotice(undefined)
    },
    asks: isPending && hasToAsk ? state : undefined,
    refresh,
    notice,
    giveUp: () => {
      session.forgetTypedPassword()
      setWish(undefined)
      setNotice(`${notSaved} Thirl asks for it again the next time.`)
    },
    dismiss: () => setNotice(undefined)
  }
}
