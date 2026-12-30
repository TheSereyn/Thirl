import type { SavedHost } from '../../../shared/hosts'
import { describeOpenFailure } from '../session/words'
import { openFailureOf } from '../session/sessionView'

/** What the list calls a host. */
export function titleOf({ name, address }: Pick<SavedHost, 'name' | 'address'>): string {
  return name || address
}

/** Why a host was not saved. */
export function describeSaveFailure(code: number): string {
  const failure = openFailureOf(code)
  return failure === 'unavailable'
    ? 'Thirl could not save the host. Check that the disk has room, and that you may write to hosts.json in Thirl’s folder.'
    : (describeOpenFailure(failure) ?? '')
}
