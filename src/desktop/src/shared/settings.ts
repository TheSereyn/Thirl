/** The colours that a terminal can have. The first is the default. */
export const terminalSchemes = ['thirl', 'gruvboxDark', 'dracula', 'highContrast'] as const
export type TerminalSchemeName = (typeof terminalSchemes)[number]

/** In pixels. */
export const fontSizes = { smallest: 8, largest: 32 }
/** As multiples of the height of the font. */
export const lineHeights = { smallest: 1, largest: 2 }
/** The longest name of a font, in characters. */
export const longestFontName = 100

/** What Thirl remembers about how the user wants it. */
export interface Settings {
  /** Lets a screen reader read what the terminal shows. */
  screenReaderMode: boolean
  /** A session keeps its password in the engine's memory, to sign in again after a drop. */
  keepPasswords: boolean
  terminalScheme: TerminalSchemeName
  /** The name of an installed font. Empty for the one that comes with Thirl. */
  terminalFont: string
  /** In pixels. */
  terminalFontSize: number
  /** The height of a row, as a multiple of the height of the font. */
  terminalLineHeight: number
}

export const defaultSettings: Settings = {
  screenReaderMode: false,
  keepPasswords: true,
  terminalScheme: 'thirl',
  terminalFont: '',
  terminalFontSize: 14,
  terminalLineHeight: 1.2
}

export interface StoredSettings {
  settings: Settings
  /** The file with the settings is damaged or cannot be opened, so these are the defaults. */
  isUnreadable: boolean
}

export function isTerminalScheme(value: unknown): value is TerminalSchemeName {
  return terminalSchemes.some((scheme) => scheme === value)
}

export function isFontName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= longestFontName && !/\p{Cc}/u.test(value)
}

export function isFontSize(value: unknown): value is number {
  const { smallest, largest } = fontSizes
  return Number.isInteger(value) && Number(value) >= smallest && Number(value) <= largest
}

export function isLineHeight(value: unknown): value is number {
  const { smallest, largest } = lineHeights
  return typeof value === 'number' && value >= smallest && value <= largest
}
