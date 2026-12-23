/** The letter on the key in the user's layout. For a layout without Latin letters, the one on a US keyboard. */
export function letterOf({ key, code }: KeyboardEvent): string {
  return /^[ -~]$/.test(key) ? key.toLowerCase() : code.replace(/^Key/, '').toLowerCase()
}
