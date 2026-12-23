/** How the panes of a tab share its space: one pane, or a split between two parts that can be split again. */
export type Layout = string | Split

export interface Split {
  id: string
  /** Whether its parts lie beside each other, or one below the other. */
  direction: Direction
  /** The part of the space that the first one has, from 0 to 1. */
  ratio: number
  parts: [Layout, Layout]
}

export type Direction = 'row' | 'column'
export type Side = 'left' | 'right' | 'up' | 'down'

/** A place in the tab. Its edges go from 0 to 1. */
export interface Place {
  left: number
  top: number
  right: number
  bottom: number
}

/** Neither part of a split gets so small that it is lost. */
export const minRatio = 0.1

const whole: Place = { left: 0, top: 0, right: 1, bottom: 1 }

/** The panes, from left to right and from top to bottom. */
export function panesOf(layout: Layout): string[] {
  return typeof layout === 'string' ? [layout] : layout.parts.flatMap(panesOf)
}

/** Gives half of a pane's space to a new one, to its right or below it. */
export function splitPane(
  layout: Layout,
  pane: string,
  added: { id: string; direction: Direction; pane: string }
): Layout {
  if (layout === pane) {
    const { id, direction } = added
    return { id, direction, ratio: 0.5, parts: [pane, added.pane] }
  }
  return changeParts(layout, (part) => splitPane(part, pane, added))
}

/** Gives a pane's space to its neighbour, and says which pane that is. Undefined without a neighbour. */
export function removePane(
  layout: Layout,
  pane: string
): { layout: Layout; neighbour: string } | undefined {
  if (typeof layout === 'string') return undefined
  const index = layout.parts.indexOf(pane)
  if (index >= 0) {
    const rest = layout.parts[1 - index]
    // Of a neighbour that is split, the pane that was next to it.
    return { layout: rest, neighbour: panesOf(rest).at(-index)! }
  }
  for (const part of layout.parts) {
    const removed = removePane(part, pane)
    if (removed) {
      const next = changeParts(layout, (other) => (other === part ? removed.layout : other))
      return { layout: next, neighbour: removed.neighbour }
    }
  }
  return undefined
}

export function resizeSplit(layout: Layout, split: string, ratio: number): Layout {
  if (typeof layout === 'string') return layout
  if (layout.id !== split) return changeParts(layout, (part) => resizeSplit(part, split, ratio))
  return { ...layout, ratio: Math.min(Math.max(ratio, minRatio), 1 - minRatio) }
}

/** Where each pane is, and the space that each split divides. */
export function placesOf(layout: Layout): {
  panes: Map<string, Place>
  splits: { split: Split; place: Place }[]
} {
  const panes = new Map<string, Place>()
  const splits: { split: Split; place: Place }[] = []
  const visit = (part: Layout, place: Place): void => {
    if (typeof part === 'string') {
      panes.set(part, place)
      return
    }
    splits.push({ split: part, place })
    if (part.direction === 'row') {
      const middle = place.left + (place.right - place.left) * part.ratio
      visit(part.parts[0], { ...place, right: middle })
      visit(part.parts[1], { ...place, left: middle })
    } else {
      const middle = place.top + (place.bottom - place.top) * part.ratio
      visit(part.parts[0], { ...place, bottom: middle })
      visit(part.parts[1], { ...place, top: middle })
    }
  }
  visit(layout, whole)
  return { panes, splits }
}

/** The pane on one side of another. Of several, the one that shares the most of the edge. */
export function paneBeside(layout: Layout, pane: string, side: Side): string | undefined {
  const { panes } = placesOf(layout)
  const from = panes.get(pane)
  if (!from) return undefined
  let best: { id: string; shared: number } | undefined
  for (const [id, place] of panes) {
    const shared = sharedEdge(from, place, side)
    if (shared > (best?.shared ?? 0)) best = { id, shared }
  }
  return best?.id
}

/** How much of an edge two places share. The edges come from sums, so they can differ by a hair. */
function sharedEdge(from: Place, to: Place, side: Side): number {
  const hair = 1e-6
  const touches = {
    left: Math.abs(to.right - from.left),
    right: Math.abs(to.left - from.right),
    up: Math.abs(to.bottom - from.top),
    down: Math.abs(to.top - from.bottom)
  }[side]
  if (touches > hair) return 0
  const shared =
    side === 'left' || side === 'right'
      ? Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top)
      : Math.min(from.right, to.right) - Math.max(from.left, to.left)
  return shared > hair ? shared : 0
}

/** Keeps the layout itself when no part changes. */
function changeParts(layout: Layout, change: (part: Layout) => Layout): Layout {
  if (typeof layout === 'string') return layout
  const [first, second] = layout.parts
  const parts: [Layout, Layout] = [change(first), change(second)]
  return parts[0] === first && parts[1] === second ? layout : { ...layout, parts }
}
