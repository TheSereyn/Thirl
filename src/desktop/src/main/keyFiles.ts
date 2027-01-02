import type { HostList } from '../shared/hosts'
import { invalid } from './calls'

/**
 * The key files that the page may name: those that the user chose in a window of the system, and those of saved hosts.
 * A page that was taken over can therefore not make the engine open any file it likes.
 */
export class KeyFiles {
  readonly #known = new Set<string>()
  readonly #ask: () => Promise<string | undefined>
  #asking?: Promise<string | undefined>

  /** @param ask Lets the user choose a file. Undefined when they chose none. */
  constructor(ask: () => Promise<string | undefined>) {
    this.#ask = ask
  }

  /** Lets the user choose one, in one window at a time. Undefined when they chose none. */
  async pick(): Promise<string | undefined> {
    this.#asking ??= this.#ask().finally(() => (this.#asking = undefined))
    const path = await this.#asking
    if (path !== undefined) this.#known.add(path)
    return path
  }

  /** Remembers those of the saved hosts, in a list that came from the engine. */
  learn<List extends HostList>(list: List): List {
    for (const { keyFile } of list.hosts) if (keyFile !== undefined) this.#known.add(keyFile)
    return list
  }

  /** @throws When the page names a file that it does not have from here. */
  check(path: unknown): string {
    if (typeof path !== 'string' || !this.#known.has(path)) throw invalid()
    return path
  }
}
