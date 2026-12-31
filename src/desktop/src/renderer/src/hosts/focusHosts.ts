/** The row with this id in the list of hosts and sessions. */
export function rowOf(id: string): HTMLElement | null {
  return document.querySelector(`[data-row="${CSS.escape(id)}"]`)
}

/**
 * Goes to a row of the list, or else to where Tab enters it, or else to the search, or else to the button that adds a
 * host.
 */
export function focusHosts(id = ''): void {
  const panel = document.querySelector('[data-hosts]')
  const row = rowOf(id) ?? panel?.querySelector<HTMLElement>('[data-row][tabindex="0"]')
  const search = panel?.querySelector<HTMLElement>('[type=search]')
  ;(row ?? search ?? panel?.querySelector('button'))?.focus()
}
