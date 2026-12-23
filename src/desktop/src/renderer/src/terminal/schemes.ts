import type { CSSProperties } from 'react'
import type { TerminalSchemeName } from '../../../shared/settings'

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
const thirl: Scheme = {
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

/** From https://github.com/morhetz/gruvbox, in its dark mode. */
const gruvboxDark: Scheme = {
  background: '#282828',
  foreground: '#EBDBB2',
  cursor: '#EBDBB2',
  selectionBackground: '#504945',
  selectionForeground: '#EBDBB2',
  matchBackground: '#7C5A12',
  currentMatchBorder: '#FABD2F',
  black: '#282828',
  red: '#CC241D',
  green: '#98971A',
  yellow: '#D79921',
  blue: '#458588',
  magenta: '#B16286',
  cyan: '#689D6A',
  white: '#A89984',
  brightBlack: '#928374',
  brightRed: '#FB4934',
  brightGreen: '#B8BB26',
  brightYellow: '#FABD2F',
  brightBlue: '#83A598',
  brightMagenta: '#D3869B',
  brightCyan: '#8EC07C',
  brightWhite: '#EBDBB2'
}

/** From https://draculatheme.com/spec. */
const dracula: Scheme = {
  background: '#282A36',
  foreground: '#F8F8F2',
  cursor: '#F8F8F2',
  selectionBackground: '#44475A',
  selectionForeground: '#F8F8F2',
  matchBackground: '#8F6A28',
  currentMatchBorder: '#F1FA8C',
  black: '#21222C',
  red: '#FF5555',
  green: '#50FA7B',
  yellow: '#F1FA8C',
  blue: '#BD93F9',
  magenta: '#FF79C6',
  cyan: '#8BE9FD',
  white: '#F8F8F2',
  brightBlack: '#6272A4',
  brightRed: '#FF6E6E',
  brightGreen: '#69FF94',
  brightYellow: '#FFFFA5',
  brightBlue: '#D6ACFF',
  brightMagenta: '#FF92DF',
  brightCyan: '#A4FFFF',
  brightWhite: '#FFFFFF'
}

/** Every colour but black has a contrast of at least 7:1 on black, which WCAG asks for at level AAA. */
const highContrast: Scheme = {
  background: '#000000',
  foreground: '#FFFFFF',
  cursor: '#FFFF00',
  selectionBackground: '#FFFFFF',
  selectionForeground: '#000000',
  matchBackground: '#0052B8',
  currentMatchBorder: '#FFFF00',
  black: '#000000',
  red: '#FF8080',
  green: '#40FF40',
  yellow: '#FFFF40',
  blue: '#8CB4FF',
  magenta: '#FF8CFF',
  cyan: '#40FFFF',
  white: '#E0E0E0',
  brightBlack: '#B0B0B0',
  brightRed: '#FFB0B0',
  brightGreen: '#A0FFA0',
  brightYellow: '#FFFFA0',
  brightBlue: '#B8D0FF',
  brightMagenta: '#FFB8FF',
  brightCyan: '#B0FFFF',
  brightWhite: '#FFFFFF'
}

/** Gives a scheme to the style of an element. */
export function schemeProperties(scheme: Scheme): CSSProperties {
  return {
    '--scheme-background': scheme.background,
    '--scheme-foreground': scheme.foreground,
    '--scheme-green': scheme.brightGreen,
    '--scheme-red': scheme.brightRed
  } as CSSProperties
}

export const schemes: Record<TerminalSchemeName, Scheme> = {
  thirl,
  gruvboxDark,
  dracula,
  highContrast
}
