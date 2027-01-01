import { errorCodes } from '../../../shared/result'
import type { SavedPasswordProblem } from '../../../shared/session'
import { shortestMasterPassword, type SavedPassword, type VaultState } from '../../../shared/vault'

/** Why the vault did not do what was asked. Undefined when the code is about something else. */
export function describeVaultProblem(code: number): string | undefined {
  switch (code) {
    case errorCodes.wrongMasterPassword:
      return 'That is not the master password. Try again. If you are sure that it is right, the vault can be damaged.'
    case errorCodes.masterPasswordTooShort:
      return `A master password needs at least ${shortestMasterPassword} characters.`
    case errorCodes.vaultDamaged:
      return 'The vault with your saved passwords is damaged. Thirl leaves the file as it is. If you have a copy of it, put that back as “vault” in Thirl’s folder.'
    case errorCodes.vaultNewer:
      return 'A newer version of Thirl made the vault. Update Thirl to use your saved passwords.'
    case errorCodes.vaultUnavailable:
      return 'Thirl could not read or save the vault. Check that the disk has room, and that you may read and write the file “vault” in Thirl’s folder.'
    case errorCodes.vaultUnprotected:
      return 'This computer cannot protect the key of the vault in memory, so Thirl does not open it. You can still type passwords when you connect.'
    case errorCodes.notEnoughMemory:
      return 'There is not enough free memory to check the master password. Close something and try again.'
    case errorCodes.vaultBusy:
      return 'Thirl is still checking another master password. Try again in a moment.'
    case errorCodes.vaultFull:
      return 'The vault is full.'
    case errorCodes.passwordNameTaken:
      return 'Another saved password has this name. Choose another name, or use that password.'
    case errorCodes.unknownPassword:
      return 'This saved password is no longer in the vault. Choose another one.'
    case errorCodes.vaultClosed:
    case errorCodes.vaultMissing:
    case errorCodes.vaultAlreadyThere:
      return 'The vault has changed in the meantime. Try again.'
    default:
      return undefined
  }
}

/** Why a password that the user typed was not saved, when that was not their choice. */
export function describeTypedProblem(code: number): string {
  if (code === errorCodes.hostChanged)
    return 'The saved host or its password was changed in the meantime.'
  if (code === errorCodes.unknownHost) return 'The host is no longer in the list.'
  return describeVaultProblem(code) ?? 'Thirl could not save it. Try again the next time.'
}

/** Why the vault cannot be used, before anybody tries. Undefined when it can. */
export function describeVaultState(state: VaultState | undefined): string | undefined {
  switch (state) {
    case 'damaged':
      return describeVaultProblem(errorCodes.vaultDamaged)
    case 'newer':
      return describeVaultProblem(errorCodes.vaultNewer)
    case 'unavailable':
      return describeVaultProblem(errorCodes.vaultUnavailable)
    default:
      return undefined
  }
}

/** How a list of saved passwords shows one. */
export function describePassword({ name, wasRefused }: SavedPassword): string {
  return wasRefused ? `${name} (refused by a host)` : name
}

/**
 * Why the user has to type a password that is saved. Undefined when they chose to.
 *
 * @param name What they call it, when the host refused it.
 */
export function describeSavedPassword(
  problem: SavedPasswordProblem,
  name?: string
): string | undefined {
  switch (problem) {
    case 'refused':
      return `The host did not accept the saved password${name ? ` “${name}”` : ''}. Type the right one.`
    case 'missing':
      return 'The saved password of this host is not in the vault.'
    case 'unavailable':
      return 'Thirl could not use the saved password. The vault can be damaged, or from a newer version of Thirl. Thirl leaves the file as it is.'
    case 'closed':
      return undefined
  }
}
