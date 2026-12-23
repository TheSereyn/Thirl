/** The colours of a terminal. */
export interface Scheme {
  background: string
  foreground: string
  cursor: string
  selectionBackground: string
  selectionForeground: string
  /** What a search found. */
  matchBackground: string
  currentMatchBorder: string
  black: string
  red: string
  green: string
  yellow: string
  blue: string
  magenta: string
  cyan: string
  white: string
  brightBlack: string
  brightRed: string
  brightGreen: string
  brightYellow: string
  brightBlue: string
  brightMagenta: string
  brightCyan: string
  brightWhite: string
}

/** The default, which goes with the colours of the app. */
export const thirlScheme: Scheme = {
  background: '#0D1522',
  foreground: '#F6DAC8',
  cursor: '#3FC1B0',
  selectionBackground: '#314A6E',
  selectionForeground: '#F6DAC8',
  matchBackground: '#76602A',
  currentMatchBorder: '#FFD285',
  black: '#19263B',
  red: '#F0716B',
  green: '#7FC77A',
  yellow: '#E8B65A',
  blue: '#6FA3EC',
  magenta: '#C792DC',
  cyan: '#3FC1B0',
  white: '#BAC6D8',
  brightBlack: '#7F92B0',
  brightRed: '#FF9C94',
  brightGreen: '#A5DE9E',
  brightYellow: '#FFD285',
  brightBlue: '#9CC3FF',
  brightMagenta: '#E0B4F0',
  brightCyan: '#7BE0D2',
  brightWhite: '#F6DAC8'
}
