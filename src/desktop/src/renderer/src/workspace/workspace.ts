import type { Destination } from '../../../shared/session'
import { titleOf, type Connection } from '../prototype/model'
import {
  destinationOf,
  isReconnecting,
  progressOf,
  showsTerminal,
  type SessionView
} from '../session/sessionView'
import {
  announceDrop,
  describeEnd,
  describePane,
  describeState,
  describeTab,
  nameOf
} from '../session/words'
import {
  paneBeside,
  panesOf,
  removePane,
  resizeSplit,
  splitPane,
  type Direction,
  type Layout,
  type Side
} from './layout'
import { addNews, gatherNews, keepNews, withoutNews, type PaneNews, type WaitingNews } from './news'

/** What the window shows: its tabs, the panes in each, and which pane gets the keys. */
export interface Workspace {
  /** In the order of the strip. Never empty. */
  tabs: TabState[]
  /** The id of the tab that shows. The user works in its current pane. */
  current: string
  /** Goes up whenever the user goes to a pane, also to the same one again. */
  turn: number
  /** What a screen reader has to say, oldest first. */
  messages: Message[]
  /** What it has to say about other panes, once it had a moment to gather. */
  news: WaitingNews
  /** How often a screen reader got the news. */
  newsRound: number
  /** Counts everything that needs an id. */
  count: number
}

export interface TabState {
  id: string
  /** In the order in which they were opened. That never changes, so that no terminal has to move on the page. */
  panes: PaneState[]
  layout: Layout
  /** The id of the pane that the user works in while this tab shows. */
  current: string
  /** What the user is asked to close, because it has a connected session. */
  closing?: Closing
}

export interface PaneState {
  id: string
  view: SessionView
  /** Not 0 while the user searches its output. Goes up when they ask for that again. */
  searching: number
  /** Its session ended unexpectedly, and the user has not been here since. */
  hasUnseenEnd: boolean
  /** PROTOTYPE. The connection that its session belongs to, and what that is called. */
  connection?: string
  title?: string
  /** PROTOTYPE. What to connect to as soon as the pane is there. A new object starts again. */
  start?: { destination: Destination }
  /** PROTOTYPE. Its tab shows the editor of a connection, and no session. */
  editing?: Editing
}

/** PROTOTYPE. */
export interface Editing {
  draft: Connection
  /** The pane whose session is being saved. */
  pane?: string
  /** The tab to go back to. */
  from: string
  isChanged: boolean
}

/** PROTOTYPE. */
export interface Opening {
  connection?: string
  title?: string
  destination: Destination
}

export interface Closing {
  /** The pane that asks. */
  pane: string
  /** Whether it is about the whole tab. */
  isTab: boolean
}

export interface Message {
  id: number
  text: string
}

export type WorkspaceAction =
  | { type: 'open' }
  /** PROTOTYPE. Opens connections in tabs, or one of them in a pane. A pane without a session is used first. */
  | { type: 'openConnections'; items: Opening[]; where: 'tab' | Direction; pane?: string }
  /** PROTOTYPE. Opens the editor in a tab, or goes to the one that has this connection. */
  | { type: 'edit'; draft: Connection; pane?: string }
  | { type: 'edited'; tab: string; isChanged: boolean }
  | { type: 'endEdit'; tab: string }
  /** PROTOTYPE. Closes every tab with a session, also one that ended. Editors stay. */
  | { type: 'endSessions' }
  /** PROTOTYPE. */
  | { type: 'link'; pane?: string; connection: string; title: string }
  | { type: 'select'; tab: string }
  /** Goes to the next tab, or to the one before. The first follows the last. */
  | { type: 'step'; by: 1 | -1 }
  /** Opens a pane beside or below another, or the current one. It offers the same destination. */
  | { type: 'split'; pane?: string; direction: Direction }
  | { type: 'enter'; pane: string }
  /** Goes to the pane on one side of the current one. */
  | { type: 'move'; side: Side }
  | { type: 'resize'; split: string; ratio: number }
  /** Closes a pane, or the current one. Asks first when its session is connected. */
  | { type: 'close'; pane?: string }
  /** Closes a tab with all of its panes. Asks first when one is connected. */
  | { type: 'closeTab'; tab: string }
  /** The user does close what a tab asks about. */
  | { type: 'confirm'; tab: string }
  /** The user does not close it after all. */
  | { type: 'keep'; tab: string }
  /** Searches the output of a pane, or of the current one. */
  | { type: 'search'; pane?: string }
  | { type: 'endSearch'; pane: string }
  | { type: 'view'; id: string; change: (last: SessionView) => SessionView }
  /** Goes to the next session that needs the user, or else to the next one that reconnects. */
  | { type: 'attend' }
  /** Gives the focus back to the current pane. */
  | { type: 'return' }
  /** The user did something that the page does not show. */
  | { type: 'say'; text: string }
  /** A screen reader gets the news so far. */
  | { type: 'hear' }
  | { type: 'said'; id: number }

export const emptyWorkspace: Workspace = {
  tabs: [newTab(1)],
  current: 'tab-1',
  turn: 1,
  messages: [],
  news: new Map(),
  newsRound: 0,
  count: 1
}

/** The id of the element with a tab's name. */
export function nameId(tab: string): string {
  return `name-of-${tab}`
}

export function currentPane(tab: TabState): PaneState {
  return paneIn(tab, tab.current)
}

/** How many connected sessions a tab asks about. */
export function countEnding(tab: TabState): number {
  return tab.panes.filter(
    ({ id, view }) => (tab.closing?.isTab || id === tab.closing?.pane) && isConnected(view)
  ).length
}

/** Sessions that reconnect, and those that need the user. Not the one that the user is with, if that needs them. */
export function countAttention(workspace: Workspace): { reconnecting: number; needing: number } {
  const panes = panesInOrder(workspace)
  return {
    reconnecting: panes.filter(({ view }) => isReconnecting(view)).length,
    needing: panes.filter((pane) => needsUser(workspace, pane)).length
  }
}

export function changeWorkspace(last: Workspace, action: WorkspaceAction): Workspace {
  return see(change(last, action))
}

/** The user sees the pane that they are in, so nothing there is news. Nor is anything about a pane that closed. */
function see(workspace: Workspace): Workspace {
  const pane = currentPane(tabInUse(workspace))
  const news = keepNews(workspace.news, (id) => id !== pane.id && !!tabWith(workspace, id))
  const next = news === workspace.news ? workspace : { ...workspace, news }
  return pane.hasUnseenEnd ? changePane(next, pane.id, { hasUnseenEnd: false }) : next
}

function change(last: Workspace, action: WorkspaceAction): Workspace {
  switch (action.type) {
    case 'open': {
      const tab = newTab(last.count + 1)
      return goTo({ ...last, tabs: [...last.tabs, tab], count: last.count + 1 }, tab.id)
    }
    case 'openConnections': {
      const { items, where } = action
      const tab = action.pane ? tabWith(last, action.pane)! : tabInUse(last)
      const free = paneIn(tab, action.pane ?? tab.current)
      const isFree = !free.view.status && !free.start && !free.editing
      let next = last
      let first: string | undefined
      items.forEach(({ connection, title, destination }, index) => {
        let pane: string
        if (index === 0 && isFree) {
          pane = free.id
          next = enter(next, pane)
        } else if (where === 'tab' || free.editing) {
          const tab = newTab(next.count + 1)
          next = { ...next, tabs: [...next.tabs, tab], count: next.count + 1 }
          pane = tab.current
        } else {
          next = split(next, tab.current, where)
          pane = tabInUse(next).current
        }
        first ??= pane
        next = changePane(next, pane, { connection, title, start: { destination } })
      })
      return first ? goTo(next, tabWith(next, first)!.id) : last
    }
    case 'edit': {
      const { draft, pane } = action
      const isOpen = ({ editing }: PaneState): boolean =>
        !!editing && (pane ? editing.pane === pane : !!draft.id && editing.draft.id === draft.id)
      const open = last.tabs.find((tab) => tab.panes.some(isOpen))
      if (open) return goTo(last, open.id)
      const tab = newTab(last.count + 1)
      const verb = pane ? 'Save' : draft.id ? 'Edit' : 'New'
      const title = verb === 'New' ? 'New connection' : `${verb} ${titleOf(draft)}`
      const editing = { draft, pane, from: last.current, isChanged: false }
      const added = { ...tab, panes: tab.panes.map((each) => ({ ...each, title, editing })) }
      return goTo({ ...last, tabs: [...last.tabs, added], count: last.count + 1 }, tab.id)
    }
    case 'edited':
      return changeTabs(last, (tab) =>
        tab.id === action.tab
          ? {
              ...tab,
              panes: tab.panes.map((pane) => ({
                ...pane,
                editing: pane.editing && { ...pane.editing, isChanged: action.isChanged }
              }))
            }
          : tab
      )
    case 'endEdit': {
      const tab = last.tabs.find(({ id }) => id === action.tab)
      if (!tab) return last
      const { from } = currentPane(tab).editing!
      const next = dropTab(last, tab)
      return next.tabs.some(({ id }) => id === from) ? goTo(next, from) : next
    }
    case 'endSessions':
      return last.tabs
        .filter(({ panes }) => !panes.some(({ editing }) => editing))
        .reduce(dropTab, last)
    case 'link':
      return changeTabs(last, (tab) => ({
        ...tab,
        panes: tab.panes.map((pane) =>
          (action.pane ? pane.id === action.pane : pane.connection === action.connection)
            ? { ...pane, connection: action.connection, title: action.title }
            : pane
        )
      }))
    case 'select':
      return goTo(last, action.tab)
    case 'step': {
      const { tabs } = last
      const index = tabs.findIndex(({ id }) => id === last.current) + action.by
      return goTo(last, tabs[(index + tabs.length) % tabs.length].id)
    }
    case 'split':
      return split(last, action.pane ?? tabInUse(last).current, action.direction)
    case 'enter':
      return enter(last, action.pane)
    case 'move': {
      const { layout, current } = tabInUse(last)
      const pane = paneBeside(layout, current, action.side)
      return pane ? enter(last, pane) : last
    }
    case 'resize':
      return changeTabs(last, (tab) => {
        const layout = resizeSplit(tab.layout, action.split, action.ratio)
        return layout === tab.layout ? tab : { ...tab, layout }
      })
    case 'close':
      return close(last, action.pane ?? tabInUse(last).current)
    case 'closeTab':
      return closeTab(last, action.tab)
    case 'confirm': {
      const tab = last.tabs.find(({ id }) => id === action.tab)
      if (!tab?.closing) return last
      return tab.closing.isTab ? dropTab(last, tab) : dropPane(last, tab, tab.closing.pane)
    }
    case 'keep':
      return goTo(changeTab(last, action.tab, { closing: undefined }), action.tab)
    case 'search':
      return search(last, action.pane ?? tabInUse(last).current)
    case 'endSearch':
      return changePane(last, action.pane, { searching: 0 })
    case 'view':
      return show(last, action.id, action.change)
    case 'attend':
      return attend(last)
    case 'return':
      return goTo(last, last.current)
    case 'say':
      return say(last, action.text)
    case 'hear':
      return gatherNews(last.news).reduce(say, {
        ...last,
        news: new Map(),
        newsRound: last.newsRound + 1
      })
    case 'said':
      return { ...last, messages: last.messages.filter(({ id }) => id !== action.id) }
  }
}

function newTab(number: number): TabState {
  const pane = newPane(number, { kind: 'ssh', address: '' })
  return { id: `tab-${number}`, panes: [pane], layout: pane.id, current: pane.id }
}

function newPane(number: number, destination: Destination): PaneState {
  return { id: `pane-${number}`, view: destination, searching: 0, hasUnseenEnd: false }
}

function isConnected(view: SessionView): boolean {
  return view.status?.state === 'connected'
}

function tabInUse(last: Workspace): TabState {
  return last.tabs.find(({ id }) => id === last.current)!
}

function tabWith(last: Workspace, pane: string): TabState | undefined {
  return last.tabs.find((tab) => tab.panes.some(({ id }) => id === pane))
}

function paneIn(tab: TabState, id: string): PaneState {
  return tab.panes.find((pane) => pane.id === id)!
}

/** Keeps each tab that does not change, so that only the others are drawn again. */
function changeTabs(last: Workspace, change: (tab: TabState) => TabState): Workspace {
  return { ...last, tabs: last.tabs.map(change) }
}

function changeTab(last: Workspace, id: string, change: Partial<TabState>): Workspace {
  return changeTabs(last, (tab) => (tab.id === id ? { ...tab, ...change } : tab))
}

function changePane(last: Workspace, id: string, change: Partial<PaneState>): Workspace {
  return changeTabs(last, (tab) => {
    if (!tab.panes.some((pane) => pane.id === id)) return tab
    const panes = tab.panes.map((pane) => (pane.id === id ? { ...pane, ...change } : pane))
    return { ...tab, panes }
  })
}

/** Goes to a tab, and to the pane in it that the user worked in last. */
function goTo(last: Workspace, id: string): Workspace {
  const index = last.tabs.findIndex((tab) => tab.id === id)
  if (index < 0) return last
  const next = { ...last, current: id, turn: last.turn + 1 }
  if (id === last.current) return next
  const { panes } = last.tabs[index]
  const { view, title, editing } = currentPane(last.tabs[index])
  const name = editing
    ? title!
    : describeTab({ ...view, address: title ?? view.address }, panes.length)
  return say(next, `${name}. Tab ${index + 1} of ${last.tabs.length}.`)
}

/** Goes to a pane in the tab that shows. */
function enter(last: Workspace, id: string): Workspace {
  const tab = tabInUse(last)
  const order = panesOf(tab.layout)
  if (!order.includes(id)) return last
  const next = { ...changeTab(last, tab.id, { current: id }), turn: last.turn + 1 }
  if (id === tab.current) return next
  const name = describePane(paneIn(tab, id).view)
  return say(next, `${name}. Pane ${order.indexOf(id) + 1} of ${order.length}.`)
}

/** The panes of all tabs, as the user sees them. */
function panesInOrder({ tabs }: Workspace): PaneState[] {
  return tabs.flatMap((tab) => panesOf(tab.layout).map((id) => paneIn(tab, id)))
}

function needsUser(workspace: Workspace, pane: PaneState): boolean {
  if (pane.id === tabInUse(workspace).current) return false
  return pane.hasUnseenEnd || progressOf(pane.view) === 'needsUser'
}

function attend(last: Workspace): Workspace {
  const panes = panesInOrder(last)
  const index = panes.findIndex(({ id }) => id === tabInUse(last).current)
  const others = [...panes.slice(index + 1), ...panes.slice(0, index)]
  const next =
    others.find((pane) => needsUser(last, pane)) ?? others.find(({ view }) => isReconnecting(view))
  // The only one is where the user is.
  if (!next) return goTo(last, last.current)
  const tab = tabWith(last, next.id)!
  return tab.id === last.current
    ? enter(last, next.id)
    : goTo(changeTab(last, tab.id, { current: next.id }), tab.id)
}

function search(last: Workspace, id: string): Workspace {
  const pane = paneIn(tabInUse(last), id)
  if (!showsTerminal(pane.view)) return last
  const next = changePane(last, id, { searching: pane.searching + 1 })
  return id === tabInUse(last).current ? next : enter(next, id)
}

function split(last: Workspace, id: string, direction: Direction): Workspace {
  const tab = tabWith(last, id)
  if (!tab || paneIn(tab, id).editing) return last
  const count = last.count + 1
  const pane = newPane(count, destinationOf(paneIn(tab, id).view))
  const added = { id: `split-${count}`, direction, pane: pane.id }
  const layout = splitPane(tab.layout, id, added)
  const next = changeTab({ ...last, count }, tab.id, { panes: [...tab.panes, pane], layout })
  return enter(next, pane.id)
}

function close(last: Workspace, id: string): Workspace {
  const tab = tabWith(last, id)
  if (!tab) return last
  if (paneIn(tab, id).editing) return closeTab(last, tab.id)
  if (!isConnected(paneIn(tab, id).view)) return dropPane(last, tab, id)
  return enter(changeTab(last, tab.id, { closing: { pane: id, isTab: false } }), id)
}

function closeTab(last: Workspace, id: string): Workspace {
  const tab = last.tabs.find((tab) => tab.id === id)
  if (!tab) return last
  const { editing } = currentPane(tab)
  if (editing?.isChanged) {
    return goTo(changeTab(last, id, { closing: { pane: tab.current, isTab: true } }), id)
  }
  if (editing) return change(last, { type: 'endEdit', tab: id })
  // The pane in use asks, unless it has nothing to end.
  const asking = [currentPane(tab), ...tab.panes].find(({ view }) => isConnected(view))
  if (!asking) return dropTab(last, tab)
  const closing = { pane: asking.id, isTab: tab.panes.length > 1 }
  return goTo(changeTab(last, id, { closing, current: asking.id }), id)
}

function dropPane(last: Workspace, tab: TabState, id: string): Workspace {
  const removed = removePane(tab.layout, id)
  if (!removed) return dropTab(last, tab)
  const { layout, neighbour } = removed
  const panes = tab.panes.filter((pane) => pane.id !== id)
  const closing = tab.closing?.pane === id ? undefined : tab.closing
  const next = changeTab(last, tab.id, { panes, layout, closing })
  return id === tab.current ? enter(next, neighbour) : next
}

function dropTab(last: Workspace, { id }: TabState): Workspace {
  const index = last.tabs.findIndex((tab) => tab.id === id)
  const tabs = last.tabs.filter((tab) => tab.id !== id)
  // The window always has a place to type an address.
  if (tabs.length === 0) return changeWorkspace({ ...last, tabs }, { type: 'open' })
  const next = id === last.current ? tabs[Math.min(index, tabs.length - 1)].id : last.current
  return goTo({ ...last, tabs }, next)
}

function show(last: Workspace, id: string, change: (last: SessionView) => SessionView): Workspace {
  const tab = tabWith(last, id)
  // A pane that was closed can still report how its session ended.
  if (!tab) return last
  const before = paneIn(tab, id).view
  const view = change(before)
  // The next session has nothing to search yet.
  const kept = showsTerminal(view) ? {} : { searching: 0 }
  // That goes at once when it is the pane in use.
  const hasUnseenEnd = endedUnexpectedly(view)
  const panes = tab.panes.map((pane) =>
    pane.id === id ? { ...pane, view, hasUnseenEnd, ...kept } : pane
  )
  const closing = closingAfter({ ...tab, panes })
  // Another pane asks now, so the user who was answering goes there.
  const current = closing && tab.closing?.pane === tab.current ? closing.pane : tab.current
  const next = changeTab(last, tab.id, { panes, closing, current })
  if (view.status === before.status && !view.openFailure) return next
  if (tab.id === last.current && id === tab.current) {
    const text = describeCurrent(before, view)
    return text ? say(next, text) : next
  }
  const news = findNews(before, view)
  if (news) return { ...next, news: addNews(last.news, id, news) }
  // While it tries again, the drop is still news.
  return isReconnecting(view) ? next : { ...next, news: withoutNews(last.news, id) }
}

function endedUnexpectedly({ status }: SessionView): boolean {
  if (status?.state !== 'ended') return false
  return status.reason !== 'closedByUser' && status.reason !== 'shellEnded'
}

/** There is nothing to ask any more once the sessions have ended by themselves. */
function closingAfter({ closing, panes }: TabState): Closing | undefined {
  if (!closing) return undefined
  const connected = panes.filter(({ view }) => isConnected(view)).map(({ id }) => id)
  if (connected.includes(closing.pane)) return closing
  return closing.isTab && connected.length > 0 ? { ...closing, pane: connected[0] } : undefined
}

/** What to say about the session that the user works in. The page says itself how it ended. */
function describeCurrent(before: SessionView, view: SessionView): string | undefined {
  const news = findNews(before, view)
  if (news?.kind === 'dropped' || news?.kind === 'connectedAgain') return news.text
  return isReconnecting(view) ? undefined : describeState(view)
}

/** What matters now about any other session: it dropped, connected again or ended, or it needs the user. */
function findNews(before: SessionView, view: SessionView): PaneNews | undefined {
  const { address, status, hadShell } = view
  if (status?.state === 'waitingToReconnect') {
    // Once for each drop, and not at every attempt.
    return isConnected(before)
      ? { kind: 'dropped', text: announceDrop(address, status.reason) }
      : undefined
  }
  if (status?.state === 'connected' && hadShell) {
    return { kind: 'connectedAgain', text: `Connected to ${address} again.` }
  }
  if (status?.state === 'ended') return { kind: 'ended', text: describeEnd(view, status) }
  return progressOf(view) === 'needsUser'
    ? { kind: 'needsUser', text: `${nameOf(address)} needs you.` }
    : undefined
}

function say(last: Workspace, text: string): Workspace {
  const count = last.count + 1
  return { ...last, count, messages: [...last.messages, { id: count, text }].slice(-10) }
}
