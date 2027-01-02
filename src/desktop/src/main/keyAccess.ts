import type { HostList } from '../shared/hosts'
import type { AgentChoice } from '../shared/session'
import { invalid } from './calls'

/** Asks the user in windows of the system, which the page can neither answer nor change. */
interface Questions {
  /** Lets the user choose a file. Undefined when they chose none. */
  chooseFile: () => Promise<string | undefined>
  /** Whether Thirl may use the SSH agent. */
  allowAgent: () => Promise<boolean>
}

/**
 * The keys that the page may sign in with: the files that the user chose in a window of the system, and the SSH agent
 * once they allowed it there. Saved hosts have what the user gave them before. So a page that was taken over cannot
 * make the engine open any file it likes, nor use the agent of somebody who does not use it in Thirl.
 */
export class KeyAccess {
  readonly #files = new Set<string>()
  #isAgentAllowed = false
  readonly #chooseFile: () => Promise<string | undefined>
  readonly #allowAgent: () => Promise<boolean>

  constructor({ chooseFile, allowAgent }: Questions) {
    this.#chooseFile = oneAtATime(chooseFile)
    this.#allowAgent = oneAtATime(allowAgent)
  }

  /** Lets the user choose a file. Undefined when they chose none. */
  async pickFile(): Promise<string | undefined> {
    const path = await this.#chooseFile()
    if (path !== undefined) this.#files.add(path)
    return path
  }

  /** Whether the page may use the SSH agent. Asks the user unless they allowed it already. */
  async mayUseAgent(): Promise<boolean> {
    if (!this.#isAgentAllowed && (await this.#allowAgent())) this.#isAgentAllowed = true
    return this.#isAgentAllowed
  }

  get isAgentAllowed(): boolean {
    return this.#isAgentAllowed
  }

  /** Remembers what the saved hosts use, in a list that came from the engine. */
  learn<List extends HostList>(list: List): List {
    for (const { keyFile, agent } of list.hosts) {
      if (keyFile !== undefined) this.#files.add(keyFile)
      if (agent) this.#isAgentAllowed = true
    }
    return list
  }

  /** @throws When the page names a file that it does not have from here. */
  checkFile(path: unknown): string {
    if (typeof path !== 'string' || !this.#files.has(path)) throw invalid()
    return path
  }

  /** @throws When the user did not allow the agent, or the key is not one. */
  checkAgent(value: unknown): AgentChoice {
    if (!this.#isAgentAllowed || typeof value !== 'object' || value === null) throw invalid()
    const key = 'key' in value ? value.key : undefined
    if (key === undefined) return {}
    if (typeof key !== 'string' || !/^SHA256:[A-Za-z0-9+/]{43}$/.test(key)) throw invalid()
    return { key }
  }
}

/** Everybody who asks while a window is open gets the answer of that one. */
function oneAtATime<T>(ask: () => Promise<T>): () => Promise<T> {
  let asking: Promise<T> | undefined
  return () => (asking ??= ask().finally(() => (asking = undefined)))
}
