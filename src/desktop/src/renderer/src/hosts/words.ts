import type { SavedHost } from '../../../shared/hosts'
import { describeOpenFailure } from '../session/words'
import { openFailureOf } from '../session/sessionView'

/** What the list calls a host. */
export function titleOf({ name, address }: Pick<SavedHost, 'name' | 'address'>): string {
  return name || address
}

/** Why a host was not saved. */
export interface SaveProblem {
  text: string
  /** The user can correct it in the address. */
  isAboutAddress: boolean
}

/** @param code The code of the engine's refusal. */
export function saveProblemOf(code: number): SaveProblem {
  const failure = openFailureOf(code)
  if (failure !== 'unavailable') {
    return { text: describeOpenFailure(failure) ?? '', isAboutAddress: true }
  }
  return {
    isAboutAddress: false,
    text: 'Thirl could not save the host. Check that the disk has room, and that you may write to hosts.json in Thirl’s folder.'
  }
}
