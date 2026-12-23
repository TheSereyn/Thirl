import type { IUnicodeVersionProvider } from '@xterm/xterm'

/**
 * How many columns each character takes. xterm.js itself knows Unicode 6 of 2010, in which most emoji
 * take one column. Hosts count two, and then the cursor would be in the wrong place.
 *
 * Emoji and combining marks come from the Unicode data of the browser. It has no property for the wide
 * East Asian characters, so their blocks are listed here.
 */
export const characterWidths: IUnicodeVersionProvider = {
  version: 'thirl',
  wcwidth: widthOf,
  charProperties: (codepoint, preceding) => {
    const width = widthOf(codepoint)
    // A mark joins the character before it, and keeps that one's width.
    const joined = width === 0 ? (preceding >> 1) & 3 : 0
    return joined > 0 ? pack(joined, true) : pack(width, false)
  }
}

type Width = 0 | 1 | 2

const wideBlocks = [
  [0x1100, 0x115f], // Hangul
  [0x2329, 0x232a], // Angle brackets
  [0x2e80, 0x303e], // Radicals and punctuation
  [0x3041, 0x33ff], // Kana, and squared words
  [0x3400, 0xa4cf], // Han, Yi
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff01, 0xff60], // Full-width forms
  [0xffe0, 0xffe6],
  [0x16fe0, 0x18dff], // Tangut, Khitan
  [0x1aff0, 0x1b2ff],
  [0x1f200, 0x1f265], // Squared words
  [0x20000, 0x3fffd]
] as const

/** Looked up for every character that a host prints, so each width is worked out once. */
const known = new Int8Array(0x20000).fill(-1)

function widthOf(codepoint: number): Width {
  if (codepoint >= known.length) return calculate(codepoint)
  if (known[codepoint] === -1) known[codepoint] = calculate(codepoint)
  return known[codepoint] as Width
}

function calculate(codepoint: number): Width {
  // Half of a pair, which the host sent wrongly.
  if (codepoint >= 0xd800 && codepoint <= 0xdfff) return 1
  const character = String.fromCodePoint(codepoint)
  if (/\p{Cc}/u.test(character)) return 0
  // The soft hyphen shows. The vowels and final letters of Hangul join the letter before them.
  if (codepoint !== 0xad && /[\p{Mn}\p{Me}\p{Cf}\u1160-\u11ff\ud7b0-\ud7ff]/u.test(character))
    return 0
  // Two of these make a flag, so each has half of its columns.
  if (/\p{Regional_Indicator}/u.test(character)) return 1
  if (/\p{Emoji_Presentation}/u.test(character)) return 2
  return wideBlocks.some(([first, last]) => codepoint >= first && codepoint <= last) ? 2 : 1
}

/** The form in which xterm.js keeps what it needs to know. */
function pack(width: number, joins: boolean): number {
  return (width << 1) | (joins ? 1 : 0)
}
