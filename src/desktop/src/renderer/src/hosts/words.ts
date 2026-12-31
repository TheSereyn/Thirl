import type { SavedHost } from '../../../shared/hosts'
import { errorCodes } from '../../../shared/result'
import { describeOpenFailure } from '../session/words'
import { openFailureOf } from '../session/sessionView'

/** What the list calls a host. */
export function titleOf({ name, address }: Pick<SavedHost, 'name' | 'address'>): string {
  return name || address
}

/** Why a change to the list was not saved. */
export interface SaveProblem {
  text: string
  /** The user can correct it in the address. */
  isAboutAddress: boolean
}

/** @param code The code of the engine's refusal. */
export function saveProblemOf(code: number): SaveProblem {
  if (code === errorCodes.unknownHost) {
    return {
      isAboutAddress: false,
      text: 'This host is no longer in the list. Another window of Thirl can have deleted it.'
    }
  }
  const failure = openFailureOf(code)
  if (failure !== 'unavailable') {
    return { text: describeOpenFailure(failure) ?? '', isAboutAddress: true }
  }
  return {
    isAboutAddress: false,
    text: 'Thirl could not save the list of hosts. Check that the disk has room, and that you may write to hosts.json in Thirl’s folder.'
  }
}
