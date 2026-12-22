import type { Api } from '../src/preload/index'
import type { EngineStatus } from '../src/shared/engineStatus'

/** What a test can do to the fake preload API, from inside the page. */
export interface Fake {
  /** The answer to engine.status(). */
  status: EngineStatus
  /** Tells the page that the engine's status changed. */
  changeStatus: (status: EngineStatus) => void
}

declare global {
  interface Window {
    fake: Fake
  }
}

/** Runs in the page before the interface does, so it can use nothing from outside itself. */
export function installFakeApi(): void {
  const statusListeners = new Set<(status: EngineStatus) => void>()

  const fake: Fake = {
    status: { state: 'running', version: '1.0' },
    changeStatus: (status) => {
      fake.status = status
      statusListeners.forEach((listener) => listener(status))
    }
  }

  const api: Api = {
    engine: {
      status: async () => fake.status,
      onStatus: (callback) => {
        statusListeners.add(callback)
        return () => statusListeners.delete(callback)
      }
    }
  }

  window.fake = fake
  window.api = api
}
