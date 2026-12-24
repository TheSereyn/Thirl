import { createContext } from 'react'
import { defaultSettings, type TerminalSchemeName } from '../../../shared/settings'

/** The colours, font and line spacing of every terminal. */
export interface Look {
  scheme: TerminalSchemeName
  /** The name of an installed font. Empty for the one that comes with Thirl. */
  font: string
  /** In pixels. */
  fontSize: number
  /** As a multiple of the height of the font. */
  lineHeight: number
}

export const TerminalLook = createContext<Look>({
  scheme: defaultSettings.terminalScheme,
  font: defaultSettings.terminalFont,
  fontSize: defaultSettings.terminalFontSize,
  lineHeight: defaultSettings.terminalLineHeight
})

/** The font for CSS. Those of Thirl follow, for when it is not installed and for the characters it lacks. */
export function fontFamilyOf(font: string): string {
  const own = getComputedStyle(document.documentElement).getPropertyValue('--font-family-mono')
  return font ? `${quoted(font)}, ${own}` : own
}

/** Letters of very different widths, so that two fonts hardly ever take the same room. */
const sample = 'mmmWWWiiilll1@'
/** A font that is missing takes the room of the one after it, whichever that is. */
const others = ['serif', 'sans-serif', 'monospace']

export function isInstalled(font: string): boolean {
  const pen = document.createElement('canvas').getContext('2d')
  if (!pen) return false
  const widthIn = (family: string): number => {
    pen.font = `72px ${family}`
    return pen.measureText(sample).width
  }
  return others.some((other) => widthIn(`${quoted(font)}, ${other}`) !== widthIn(other))
}

/** The user can type anything, and it must stay one name. */
function quoted(font: string): string {
  return `"${font.replace(/["\\]/g, '\\$&')}"`
}
