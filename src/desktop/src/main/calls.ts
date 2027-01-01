import { ResponseError, type MessageConnection } from 'vscode-jsonrpc/node'
import { errorCodes, type Result } from '../shared/result'

/** Asks the engine something for the page, and checks the answer. */
export type Call = <T>(
  method: string,
  request: object | undefined,
  parse: (answer: unknown) => T
) => Promise<Result<T>>

/**
 * Makes the calls that the page asks for. The page gets a code, never the message of an error, which
 * can hold paths or data.
 *
 * @param connection Read for each call, because it can change.
 */
export function callsTo(connection: () => MessageConnection): Call {
  return async (method, request, parse) => {
    try {
      const answer: unknown = await (request
        ? connection().sendRequest(method, request)
        : connection().sendRequest(method))
      return { ok: true, value: parse(answer) }
    } catch (error) {
      if (error instanceof ResponseError) return { ok: false, code: error.code }
      console.error(`${method} failed:`, error instanceof Error ? error.message : error)
      return { ok: false, code: errorCodes.engineUnavailable }
    }
  }
}

/** For the calls that the engine answers without a value. */
export function nothing(): void {
  // There is nothing to check.
}

export function invalid(): Error {
  return new Error('Invalid value from the page')
}

export function checkText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string' || value.length > maxLength) throw invalid()
  return value
}

/** The id of a saved host, a folder or a saved password. Any short text, because the engine knows what there is. */
export function checkId(value: unknown): string {
  return checkText(value, 100)
}

export function checkCount(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) {
    throw new Error('Invalid value from the page')
  }
  return Number(value)
}
