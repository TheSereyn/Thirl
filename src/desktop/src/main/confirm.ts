import type { PasswordQuestion } from '../shared/session'

/** Longer names are cut, so that they cannot push the rest out of sight. */
const longestShown = 60

/** What the window about a new host says. The page can give a password any name, so a name must not look like more. */
export function describeNewHost({ name, host, wasRefused }: PasswordQuestion): {
  message: string
  detail: string
} {
  // No line breaks, and nothing that changes the direction of the text.
  const plain = [...name.replace(/[\p{C}\p{Zl}\p{Zp}“”]/gu, '')]
  const shown =
    plain.length > longestShown ? `${plain.slice(0, longestShown).join('')}…` : plain.join('')
  const refused = wasRefused
    ? ' A host did not accept this password, and more wrong tries can lock the account.'
    : ''
  return {
    message: `Send a saved password to ${host}?`,
    detail: `If you send it, that host learns the password, and Thirl uses it there from now on.${refused}\n\nName of the password: “${shown}”`
  }
}
