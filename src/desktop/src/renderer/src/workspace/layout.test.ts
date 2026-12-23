import { expect, test } from 'vitest'
import {
  paneBeside,
  panesOf,
  removePane,
  resizeSplit,
  splitPane,
  type Direction,
  type Layout
} from './layout'

function split(id: string, direction: Direction, first: Layout, second: Layout): Layout {
  return { id, direction, ratio: 0.5, parts: [first, second] }
}

const rightIsSplit = split('s1', 'row', 'a', split('s2', 'row', 'b', 'c'))
const leftIsSplit = split('s1', 'row', split('s2', 'row', 'a', 'b'), 'c')

test('a pane that closes gives way to the one that was next to it', () => {
  expect(removePane(rightIsSplit, 'a')).toMatchObject({ neighbour: 'b', layout: { id: 's2' } })
  expect(removePane(leftIsSplit, 'c')).toMatchObject({ neighbour: 'b', layout: { id: 's2' } })
  expect(removePane(leftIsSplit, 'a')).toMatchObject({
    neighbour: 'b',
    layout: { id: 's1', parts: ['b', 'c'] }
  })
})

test('the last pane, and one that is not there, cannot be removed', () => {
  expect(removePane('a', 'a')).toBeUndefined()
  expect(removePane(rightIsSplit, 'x')).toBeUndefined()
})

test('a split changes nothing when its pane is not there', () => {
  expect(splitPane(rightIsSplit, 'x', { id: 's3', direction: 'row', pane: 'd' })).toBe(rightIsSplit)
  const more = splitPane(rightIsSplit, 'b', { id: 's3', direction: 'column', pane: 'd' })
  expect(panesOf(more)).toEqual(['a', 'b', 'd', 'c'])
})

test('of several panes on a side, the one with the most of the edge is beside it', () => {
  const layout = split('s1', 'row', 'a', {
    ...(split('s2', 'column', 'b', 'c') as object),
    ratio: 0.3
  } as Layout)

  expect(paneBeside(layout, 'a', 'right')).toBe('c')
  expect(paneBeside(layout, 'b', 'left')).toBe('a')
  expect(paneBeside(layout, 'b', 'up')).toBeUndefined()
  expect(paneBeside(layout, 'x', 'up')).toBeUndefined()
})

test.each([
  [-1, 0.1],
  [2, 0.9],
  [0.25, 0.25]
])('a ratio of %d becomes %d', (ratio, expected) => {
  expect(resizeSplit(rightIsSplit, 's1', ratio)).toMatchObject({ ratio: expected })
})
