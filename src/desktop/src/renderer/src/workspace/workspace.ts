import { progressOf, type SessionView } from '../session/sessionView'
import { describeEnd, describeState, describeTab, nameOf } from '../session/words'

/** What the window shows: its panes, each in a tab of its own, and which one gets the keys. */
export interface Workspace {
  /** In the order of their tabs. Never empty. */
  panes: PaneState[]
  /** The id of the pane that the user works in. */
  current: string
  /** Goes up whenever the user goes to a pane, also to the same one again. */
  turn: number
  /** What a screen reader has to say, oldest first. */
  messages: Message[]
  /** Counts everything that needs an id. */
  count: number
}

export interface PaneState {
  id: string
  view: SessionView
  /** The user is asked whether to close it, because its session is connected. */
  closing: boolean
}

export interface Message {
  id: number
  text: string
}

export type WorkspaceAction =
  | { type: 'open' }
  | { type: 'select'; id: string }
  /** Goes to the next tab, or to the one before. The first follows the last. */
  | { type: 'step'; by: 1 | -1 }
  /** Closes a pane, or the current one. Asks first when its session is connected, unless that was done. */
  | { type: 'close'; id?: string; confirmed?: boolean }
  /** The user does not close the pane after all. */
  | { type: 'keep'; id: string }
  | { type: 'view'; id: string; change: (last: SessionView) => SessionView }
  | { type: 'said'; id: number }

const firstPane = newPane(1)

export const emptyWorkspace: Workspace = {
  panes: [firstPane],
  current: firstPane.id,
  turn: 1,
  messages: [],
  count: 1
}

/** The id of the element with a pane's tab, which gives the pane its name. */
export function tabId(pane: string): string {
  return `tab-of-${pane}`
}

export function changeWorkspace(last: Workspace, action: WorkspaceAction): Workspace {
  switch (action.type) {
    case 'open': {
      const pane = newPane(last.count + 1)
      const panes = [...last.panes, pane]
      return goTo({ ...last, panes, count: last.count + 1 }, pane.id)
    }
    case 'select':
      return goTo(last, action.id)
    case 'step': {
      const { panes } = last
      const index = panes.findIndex(({ id }) => id === last.current) + action.by
      return goTo(last, panes[(index + panes.length) % panes.length].id)
    }
    case 'close':
      return close(last, action.id ?? last.current, action.confirmed ?? false)
    case 'keep':
      return goTo(changePane(last, action.id, { closing: false }), action.id)
    case 'view':
      return show(last, action.id, action.change)
    case 'said':
      return { ...last, messages: last.messages.filter(({ id }) => id !== action.id) }
  }
}

function newPane(number: number): PaneState {
  return { id: `pane-${number}`, view: { address: '' }, closing: false }
}

function changePane(last: Workspace, id: string, change: Partial<PaneState>): Workspace {
  const panes = last.panes.map((pane) => (pane.id === id ? { ...pane, ...change } : pane))
  return { ...last, panes }
}

function goTo(last: Workspace, id: string): Workspace {
  const index = last.panes.findIndex((pane) => pane.id === id)
  if (index < 0) return last
  const next = { ...last, current: id, turn: last.turn + 1 }
  if (id === last.current) return next
  const name = describeTab(last.panes[index].view)
  return say(next, `${name}. Tab ${index + 1} of ${last.panes.length}.`)
}

function close(last: Workspace, id: string, confirmed: boolean): Workspace {
  const index = last.panes.findIndex((pane) => pane.id === id)
  if (index < 0) return last
  if (!confirmed && last.panes[index].view.status?.state === 'connected') {
    return changePane(goTo(last, id), id, { closing: true })
  }
  const panes = last.panes.filter((pane) => pane.id !== id)
  // The window always has a place to type an address.
  if (panes.length === 0) return changeWorkspace({ ...last, panes }, { type: 'open' })
  const next = id === last.current ? panes[Math.min(index, panes.length - 1)].id : last.current
  return goTo({ ...last, panes }, next)
}

function show(last: Workspace, id: string, change: (last: SessionView) => SessionView): Workspace {
  const pane = last.panes.find((pane) => pane.id === id)
  // A pane that was closed can still report how its session ended.
  if (!pane) return last
  const view = change(pane.view)
  const closing = pane.closing && view.status?.state === 'connected'
  const next = changePane(last, id, { view, closing })
  const text =
    view.status === pane.view.status && !view.openFailure
      ? undefined
      : newsOf(view, id === last.current)
  return text ? say(next, text) : next
}

/**
 * What to say about a session that changed. Of one that the user does not see, only what matters now: it
 * ended, or it needs them. A pane that they do see says itself how its session ended.
 */
function newsOf(view: SessionView, isCurrent: boolean): string | undefined {
  const { address, status } = view
  if (isCurrent) return status && describeState(address, status)
  if (status?.state === 'ended') return describeEnd(address, status)
  return progressOf(view) === 'needsUser' ? `${nameOf(address)} needs you.` : undefined
}

function say(last: Workspace, text: string): Workspace {
  const count = last.count + 1
  return { ...last, count, messages: [...last.messages, { id: count, text }].slice(-10) }
}
