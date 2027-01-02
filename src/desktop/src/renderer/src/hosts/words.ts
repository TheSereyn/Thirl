import type { SavedHost } from '../../../shared/hosts'
import { errorCodes } from '../../../shared/result'
import { describeOpenFailure } from '../session/words'
import { openFailureOf } from '../session/sessionView'
import { describeVaultProblem } from '../vault/words'

/** What the list calls a host. */
export function titleOf({ name, address }: Pick<SavedHost, 'name' | 'address'>): string {
  return name || address
}

/** Why a change to the list was not saved. */
export interface SaveProblem {
  text: string
  /** Where the user can correct it. */
  field?: 'address' | 'folderName' | 'place' | 'masterPassword' | 'passwordName' | 'savedPassword'
}

const vaultFields: Partial<Record<number, SaveProblem['field']>> = {
  [errorCodes.wrongMasterPassword]: 'masterPassword',
  [errorCodes.masterPasswordTooShort]: 'masterPassword',
  [errorCodes.passwordNameTaken]: 'passwordName',
  [errorCodes.unknownPassword]: 'savedPassword'
}

/** @param code The code of the engine's refusal. */
export function saveProblemOf(code: number): SaveProblem {
  switch (code) {
    case errorCodes.unknownHost:
      return {
        text: 'The list has changed in the meantime, and this is no longer in the list.'
      }
    case errorCodes.agentNotAllowed:
      return {
        text: 'The host was not saved, because you did not allow Thirl to use your SSH agent. Save again to be asked again, or choose another way to sign in.'
      }
    case errorCodes.folderChanged:
      return {
        text: 'What the folder holds has changed in the meantime, so nothing was deleted. Look at it again.'
      }
    case errorCodes.folderNameTaken:
      return { field: 'folderName', text: 'There is already a folder with this name here.' }
    case errorCodes.passwordInAddress:
      return {
        field: 'address',
        text: 'Thirl does not save a username with a colon, because a password can follow the colon, and saved hosts are plain text. Type only the username before the @, such as admin@switch-1. Thirl asks for the password when you connect.'
      }
    case errorCodes.folderTooDeep:
      return { field: 'place', text: 'Folders can be at most 10 levels deep.' }
    case errorCodes.folderInsideItself:
      return {
        field: 'place',
        text: 'A folder cannot move into itself, or into a folder inside it. Choose another place.'
      }
  }
  const vault = describeVaultProblem(code)
  if (vault) return { text: vault, field: vaultFields[code] }
  const failure = openFailureOf(code)
  if (failure !== 'unavailable') {
    return { field: 'address', text: describeOpenFailure(failure) ?? '' }
  }
  return {
    text: 'Thirl could not save the list of hosts. Check that the disk has room, and that you may write to hosts.json in Thirl’s folder.'
  }
}

/** A password that an earlier version let into the address of these hosts, and that is no longer there. */
export interface PasswordRemoval {
  hosts: SavedHost[]
  /** The file could not be saved without it. */
  isStillInFile: boolean
}

/** What was done to hosts from an earlier version, which let a password into an address. */
export function describeRemoval({ hosts, isStillInFile }: PasswordRemoval): string {
  const names = hosts.map(titleOf).join(', ')
  if (isStillInFile) {
    return `A password can follow the colon in the username of ${names}, and saved hosts are plain text. Thirl does not use it, but could not take it out of hosts.json. Check that the disk has room, and that you may write to that file, and start Thirl again.`
  }
  return `Thirl removed what followed the colon in the username of ${names}. It can be a password, and saved hosts are plain text. Thirl asks for the password when you connect.`
}

export function countOf(count: number, one: string): string {
  return `${count || 'no'} ${one}${count === 1 ? '' : 's'}`
}

/** What goes together with a folder. */
export function describeHolding(hosts: number, folders: number): string {
  const inside = folders ? ` and ${countOf(folders, 'folder')}` : ''
  const both = `It holds ${countOf(hosts, 'host')}${inside}`
  return hosts + folders ? `${both}. Deleting it deletes them as well.` : `${both}.`
}
