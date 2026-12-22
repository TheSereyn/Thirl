/** Why the engine is not available. The interface turns each reason into words. */
export type EngineFailure = 'missing' | 'no-answer' | 'version-mismatch' | 'stopped'

export type EngineStatus =
  | { state: 'starting' }
  | { state: 'running'; version: string }
  | { state: 'failed'; reason: EngineFailure }
