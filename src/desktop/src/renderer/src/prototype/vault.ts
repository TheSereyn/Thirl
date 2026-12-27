// PROTOTYPE. A pretend vault for "How the launch and lock screens behave". It protects nothing.
import { useEffect, useRef, useState, type RefObject } from 'react'

export type Variant = 'A' | 'B' | 'C'
export const variants: Record<Variant, string> = {
  A: 'One question at a time',
  B: 'All choices listed',
  C: 'Sheet at the side'
}

export const starts = {
  first: 'First start, no vault',
  vault: 'Has a vault',
  damaged: 'Vault is damaged',
  newer: 'Vault from a newer Thirl',
  off: 'Has a vault, launch screen off'
} as const
export type Start = keyof typeof starts

export type VaultState = 'none' | 'closed' | 'open'
export type Trouble = 'damaged' | 'newer'

export const troubles: Record<Trouble, { title: string; text: string }> = {
  damaged: {
    title: 'Thirl cannot read your vault',
    text: 'The vault file is damaged. Thirl has not changed it. If you have a backup, you can restore it.'
  },
  newer: {
    title: 'Your vault needs a newer Thirl',
    text: 'A newer version of Thirl has used this vault. Update Thirl to unlock it. Nothing in it has changed.'
  }
}

export type Screen =
  | { kind: 'launch' }
  | { kind: 'lock' }
  /** While working: the sessions stay in reach, and cancelling goes back to them. */
  | { kind: 'ask'; want: 'unlock' | 'create'; why?: string; then?: () => void; orElse?: () => void }

export interface ScreenProps {
  screen: Screen
  vault: VaultState
  trouble?: Trouble
  /** How many sessions would end. */
  sessions: number
  onUnlock: () => void
  onCreate: (hasBackup: boolean) => void
  onSkip: () => void
  onCancel: () => void
}

export const shortest = 12
/** As long as Argon2id is meant to take. */
const derivation = 1000

/** Every password is right, except "wrong". */
export function useUnlock(onUnlock: () => void): {
  field: RefObject<HTMLInputElement | null>
  isBusy: boolean
  wrong: number
  submit: () => void
} {
  const field = useRef<HTMLInputElement>(null)
  const [isBusy, setBusy] = useState(false)
  const [wrong, setWrong] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return {
    field,
    isBusy,
    wrong,
    submit: () => {
      if (isBusy || !field.current) return
      const typed = field.current.value
      if (!typed) return field.current.focus()
      field.current.value = ''
      setBusy(true)
      timer.current = setTimeout(() => {
        setBusy(false)
        if (typed !== 'wrong') return onUnlock()
        setWrong((last) => last + 1)
        field.current?.focus()
      }, derivation)
    }
  }
}

export function useCreate(onCreate: () => void): {
  first: RefObject<HTMLInputElement | null>
  second: RefObject<HTMLInputElement | null>
  length: number
  problem?: { at: 'first' | 'second'; text: string; count: number }
  isBusy: boolean
  typed: () => void
  submit: () => void
} {
  const first = useRef<HTMLInputElement>(null)
  const second = useRef<HTMLInputElement>(null)
  const [length, setLength] = useState(0)
  const [isBusy, setBusy] = useState(false)
  const [problem, setProblem] = useState<{ at: 'first' | 'second'; text: string; count: number }>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const refuse = (at: 'first' | 'second', text: string): void => {
    setProblem((last) => ({ at, text, count: (last?.count ?? 0) + 1 }))
    ;(at === 'first' ? first : second).current?.focus()
  }
  return {
    first,
    second,
    length,
    problem,
    isBusy,
    typed: () => {
      setLength([...(first.current?.value ?? '')].length)
      setProblem(undefined)
    },
    submit: () => {
      if (isBusy) return
      const password = first.current?.value ?? ''
      if ([...password].length < shortest) {
        return refuse('first', `Use at least ${shortest} characters.`)
      }
      if (password !== second.current?.value) return refuse('second', 'The two are not the same.')
      setBusy(true)
      timer.current = setTimeout(onCreate, derivation)
    }
  }
}

/** These have a saved password, and the web servers ask for theirs. All others sign in at once. */
export const isSaved = (address: string): boolean => address.startsWith('admin@10.1.')
export const asksForPassword = (address: string): boolean => address.startsWith('deploy@')
