/** The letter on the key in the user's layout. For a layout without Latin letters, the one on a US keyboard. */
export function letterOf({ key, code }: KeyboardEvent): string {
  return /^[ -~]$/.test(key) ? key.toLowerCase() : code.replace(/^Key/, '').toLowerCase()
}

/** Ctrl+Shift+B, which sends a break over a session that can. */
export function isBreakKey(event: KeyboardEvent): boolean {
  const { ctrlKey, shiftKey, altKey, metaKey } = event
  return ctrlKey && shiftKey && !altKey && !metaKey && letterOf(event) === 'b'
}
