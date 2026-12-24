import type { MessageConnection } from 'vscode-jsonrpc/node'
import type { Result } from '../shared/result'
import {
  isFontName,
  isFontSize,
  isLineHeight,
  isTerminalScheme,
  type Settings,
  type StoredSettings
} from '../shared/settings'
import { callsTo, invalid, nothing, type Call } from './calls'
import { parseSettings } from './messages'

/** The calls about settings that the page can make. The engine keeps the settings. */
export class SettingsCalls {
  readonly #call: Call

  constructor(connection: () => MessageConnection) {
    this.#call = callsTo(connection)
  }

  read(): Promise<Result<StoredSettings>> {
    return this.#call('settings/read', undefined, parseSettings)
  }

  change(changes: unknown): Promise<Result<void>> {
    return this.#call('settings/change', checkChanges(changes), nothing)
  }
}

function checkChanges(value: unknown): Partial<Settings> {
  if (typeof value !== 'object' || value === null) throw invalid()
  const changes: Partial<Settings> = {}
  if ('screenReaderMode' in value) {
    if (typeof value.screenReaderMode !== 'boolean') throw invalid()
    changes.screenReaderMode = value.screenReaderMode
  }
  if ('keepPasswords' in value) {
    if (typeof value.keepPasswords !== 'boolean') throw invalid()
    changes.keepPasswords = value.keepPasswords
  }
  if ('terminalScheme' in value) {
    if (!isTerminalScheme(value.terminalScheme)) throw invalid()
    changes.terminalScheme = value.terminalScheme
  }
  if ('terminalFont' in value) {
    if (!isFontName(value.terminalFont)) throw invalid()
    changes.terminalFont = value.terminalFont
  }
  if ('terminalFontSize' in value) {
    if (!isFontSize(value.terminalFontSize)) throw invalid()
    changes.terminalFontSize = value.terminalFontSize
  }
  if ('terminalLineHeight' in value) {
    if (!isLineHeight(value.terminalLineHeight)) throw invalid()
    changes.terminalLineHeight = value.terminalLineHeight
  }
  return changes
}
