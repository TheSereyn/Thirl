import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { windowBackground } from '../../../shared/background'
import { schemes } from '../terminal/schemes'

const { thirl: thirlScheme } = schemes
const tokens = readFileSync(join(import.meta.dirname, '_tokens.css'), 'utf8')

function token(name: string): string {
  const [, value] = tokens.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`)) ?? []
  if (!value) throw new Error(`There is no colour ${name}`)
  return value.toUpperCase()
}

/** The contrast between two colours, as WCAG 2.2 defines it. */
function contrast(one: string, other: string): number {
  const [lighter, darker] = [luminance(one), luminance(other)].sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

function luminance(colour: string): number {
  const [red, green, blue] = [1, 3, 5]
    .map((start) => Number.parseInt(colour.slice(start, start + 2), 16) / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

test('measures contrast as WCAG does', () => {
  expect(contrast('#FFFFFF', '#000000')).toBeCloseTo(21, 5)
  // A well-known pair: the lightest grey on white that passes AA.
  expect(contrast('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2)
})

test.each([
  ['text', 'surface'],
  ['text', 'surface-raised'],
  ['text', 'selection'],
  ['text-muted', 'surface'],
  ['text-muted', 'surface-raised'],
  ['danger', 'surface'],
  ['danger', 'surface-raised'],
  ['on-primary', 'primary']
])('%s can be read on %s', (text, background) => {
  expect(contrast(token(text), token(background))).toBeGreaterThanOrEqual(4.5)
})

test.each([
  ['control', 'surface'],
  ['control', 'surface-raised'],
  // Focus, and the mark of the current tab.
  ['primary', 'surface'],
  ['primary', 'surface-raised']
])('the edge %s can be seen on %s', (edge, background) => {
  expect(contrast(token(edge), token(background))).toBeGreaterThanOrEqual(3)
})

test('the window has the same background while it loads', () => {
  expect(windowBackground).toBe(token('surface'))
})

test('the Thirl scheme goes with the app', () => {
  expect(thirlScheme.background).toBe(token('surface'))
  expect(thirlScheme.foreground).toBe(token('text'))
  expect(thirlScheme.cursor).toBe(token('primary'))
  expect(thirlScheme.selectionBackground).toBe(token('selection'))
})

const { black, background, foreground, cursor } = thirlScheme
const { selectionForeground, selectionBackground } = thirlScheme

/** The 16 colours of a host, without black, which is meant as a background. */
const others = Object.entries(thirlScheme).filter(([name]) =>
  /^(bright.*|red|green|yellow|blue|magenta|cyan|white)$/.test(name)
)

test('a scheme has 16 colours', () => {
  expect(others.length).toBe(15)
})

test.each([['foreground', foreground], ['cursor', cursor], ...others])(
  '%s of the Thirl scheme can be read on its background',
  (_name, colour) => {
    expect(contrast(colour, background)).toBeGreaterThanOrEqual(5.7)
  }
)

test('selected text of the Thirl scheme can be read', () => {
  expect(contrast(selectionForeground, selectionBackground)).toBeGreaterThanOrEqual(4.5)
})

test('black of the Thirl scheme can be read on its other colours', () => {
  for (const [, colour] of others) {
    expect(contrast(black, colour)).toBeGreaterThanOrEqual(4.8)
  }
})

test.each(Object.entries(schemes))('text and matches can be read in the scheme %s', (_, scheme) => {
  expect(contrast(scheme.foreground, scheme.background)).toBeGreaterThanOrEqual(4.5)
  expect(contrast(scheme.selectionForeground, scheme.selectionBackground)).toBeGreaterThanOrEqual(
    4.5
  )
  expect(contrast(scheme.foreground, scheme.matchBackground)).toBeGreaterThanOrEqual(4.5)
  expect(contrast(scheme.currentMatchBorder, scheme.background)).toBeGreaterThanOrEqual(4.5)
  // The current match has a line around it. The others have only their background.
  expect(contrast(scheme.matchBackground, scheme.background)).toBeGreaterThanOrEqual(2.3)
})

test('every colour of the high-contrast scheme has a high contrast', () => {
  const {
    background,
    foreground,
    black,
    selectionBackground,
    selectionForeground,
    matchBackground,
    ...others
  } = schemes.highContrast
  expect([black, selectionForeground]).toEqual([background, background])
  for (const colour of [foreground, selectionBackground, ...Object.values(others)]) {
    expect(contrast(colour, background)).toBeGreaterThanOrEqual(7)
  }
  expect(contrast(foreground, matchBackground)).toBeGreaterThanOrEqual(7)
})
