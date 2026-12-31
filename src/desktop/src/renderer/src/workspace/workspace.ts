import type { SavedHost } from '../../../shared/hosts'
import {
  isOpen,
  isReconnecting,
  linkedTo,
  progressOf,
  showsTerminal,
  usesEarlierDetails,
  type Progress,
  type SessionView,
  type LinkedDestination
} from '../session/sessionView'
import { announceDrop, describeEnd, describeState, describeTab, nameOf } from '../session/words'
import { addNews, gatherNews, keepNews, withoutNews, type TabNews, type WaitingNews } from './news'

/** What the window shows: its tabs, and which one the user works in. */
export interface Workspace {
  /** In the order of the strip. Never empty. */
  tabs: TabState[]
  /** The id of the tab that shows. */
  current: string
  /** Goes up whenever the user goes to a tab, also to the same one again. */
  turn: number
  /** What a screen reader has to say, oldest first. */
  messages: Message[]
  /** What it has to say about other tabs, once it had a moment to gather. */
  news: WaitingNews
  /** How often a screen reader got the news. */
  newsRound: number
  /** Counts everything that needs an id. */
  count: number
}

/** A tab, which has one session, or a place to start one. */
export interface TabState {
  id: string
  view: SessionView
  /** It is about to open a session with this by itself, in place of the one that it has. */
  connectTo?: LinkedDestination
  /** Not 0 while the user searches its output. Goes up when they ask for that again. */
  searching: number
  /** Its session ended unexpectedly, and the user has not been here since. */
  hasUnseenEnd: boolean
  /** The user is asked whether to close it, because its session is connected. */
  asksToClose: boolean
}

export interface Message {
  id: number
  text: string
}

export type WorkspaceAction =
  | { type: 'open' }
  /**
   * Goes to the open session of a saved host. Without one, or when the user wants another, it opens a session, in the
   * current tab when that has none that is open, or else in a new one.
   */
  | { type: 'connect'; host: SavedHost; another?: boolean }
  /** Ends the open sessions that use earlier details of a host, and starts them again as it is now. */
  | { type: 'restart'; host: SavedHost }
  /** A tab opens the session that it was about to. */
  | { type: 'connecting'; tab: string }
  | { type: 'select'; tab: string }
  /** Goes to the next tab, or to the one before. The first follows the last. */
  | { type: 'step'; by: 1 | -1 }
  /** Closes a tab, or the current one. Asks first when its session is connected. */
  | { type: 'close'; tab?: string }
  /** The user does close a tab that asks. */
  | { type: 'confirm'; tab: string }
  /** The user does not close it after all. */
  | { type: 'keep'; tab: string }
  /** Searches the output in the current tab. */
  | { type: 'search' }
  | { type: 'endSearch'; tab: string }
  | { type: 'view'; tab: string; change: (last: SessionView) => SessionView }
  /** Goes to the next session that needs the user, or else to the next one that reconnects. */
  | { type: 'attend' }
  /** Gives the focus back to the current tab. */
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

/** Sessions that reconnect, and those that need the user. Not the one that the user is with, if that needs them. */
export function countAttention(workspace: Workspace): { reconnecting: number; needing: number } {
  const { tabs } = workspace
  return {
    reconnecting: tabs.filter(({ view }) => isReconnecting(view)).length,
    needing: tabs.filter((tab) => needsUser(workspace, tab)).length
  }
}

export function changeWorkspace(last: Workspace, action: WorkspaceAction): Workspace {
  return see(change(last, action))
}

/** The user sees the tab that they are in, so nothing there is news. Nor is anything about a tab that closed. */
function see(workspace: Workspace): Workspace {
  const { current } = workspace
  const news = keepNews(workspace.news, (id) => id !== current && !!tabOf(workspace, id))
  const next = news === workspace.news ? workspace : { ...workspace, news }
  return tabInUse(workspace).hasUnseenEnd ? changeTab(next, current, { hasUnseenEnd: false }) : next
}

function change(last: Workspace, action: WorkspaceAction): Workspace {
  switch (action.type) {
    case 'open': {
      const tab = newTab(last.count + 1)
      return goTo({ ...last, tabs: [...last.tabs, tab], count: last.count + 1 }, tab.id)
    }
    case 'connect':
      return connect(last, action.host, action.another ?? false)
    case 'restart':
      return restart(last, action.host)
    case 'connecting':
      return changeTab(last, action.tab, { connectTo: undefined })
    case 'select':
      return goTo(last, action.tab)
    case 'step': {
      const { tabs } = last
      const index = tabs.findIndex(({ id }) => id === last.current) + action.by
      return goTo(last, tabs[(index + tabs.length) % tabs.length].id)
    }
    case 'close':
      return close(last, action.tab ?? last.current)
    case 'confirm':
      return tabOf(last, action.tab)?.asksToClose ? drop(last, action.tab) : last
    case 'keep':
      return goTo(changeTab(last, action.tab, { asksToClose: false }), action.tab)
    case 'search': {
      const { id, view, searching } = tabInUse(last)
      return showsTerminal(view) ? changeTab(last, id, { searching: searching + 1 }) : last
    }
    case 'endSearch':
      return changeTab(last, action.tab, { searching: 0 })
    case 'view':
      return show(last, action.tab, action.change)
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

/** The tabs that have a session, or had one. */
export function sessionsOf({ tabs }: Workspace): TabState[] {
  return tabs.filter(({ view }) => view.status !== undefined || isOpen(view))
}

/** The open sessions of a saved host that use details from before it was changed. */
export function earlierSessionsOf({ tabs }: Workspace, host: SavedHost): TabState[] {
  return tabs.filter(
    ({ view }) => view.host?.id === host.id && isOpen(view) && usesEarlierDetails(view, host)
  )
}

/** How the first open session of each saved host is doing, for those that have one. */
export function progressByHost(sessions: TabState[]): Map<string, Progress> {
  const progress = new Map<string, Progress>()
  for (const { view } of sessions) {
    if (view.host && isOpen(view) && !progress.has(view.host.id)) {
      progress.set(view.host.id, progressOf(view))
    }
  }
  return progress
}

function connect(last: Workspace, host: SavedHost, another: boolean): Workspace {
  const { tabs } = last
  const open =
    tabs.find(({ connectTo }) => connectTo?.host?.id === host.id) ??
    tabs.find(({ view }) => view.host?.id === host.id && isOpen(view))
  if (open && !another) return goTo(last, open.id)
  const tab = tabInUse(last)
  // Output that is still there is worth keeping.
  const isFree = !isOpen(tab.view) && !tab.view.hasOutput && !tab.connectTo
  const next = isFree ? goTo(last, tab.id) : change(last, { type: 'open' })
  return changeTab(next, next.current, { connectTo: linkedTo(host) })
}

function restart(last: Workspace, host: SavedHost): Workspace {
  const tabs = earlierSessionsOf(last, host).map(({ id }) => id)
  if (tabs.length === 0) return last
  const connectTo = linkedTo(host)
  const next = tabs.reduce((all, id) => changeTab(all, id, { connectTo }), last)
  // To one that starts again, because it can need the user.
  return goTo(next, tabs.includes(last.current) ? last.current : tabs[0])
}

function newTab(number: number): TabState {
  return {
    id: `tab-${number}`,
    view: { kind: 'ssh', address: '' },
    searching: 0,
    hasUnseenEnd: false,
    asksToClose: false
  }
}

function isConnected(view: SessionView): boolean {
  return view.status?.state === 'connected'
}

function tabOf(last: Workspace, id: string): TabState | undefined {
  return last.tabs.find((tab) => tab.id === id)
}

function tabInUse(last: Workspace): TabState {
  return tabOf(last, last.current)!
}

/** Keeps each tab that does not change, so that only the other is drawn again. */
function changeTab(last: Workspace, id: string, change: Partial<TabState>): Workspace {
  return { ...last, tabs: last.tabs.map((tab) => (tab.id === id ? { ...tab, ...change } : tab)) }
}

function goTo(last: Workspace, id: string): Workspace {
  const index = last.tabs.findIndex((tab) => tab.id === id)
  if (index < 0) return last
  const next = { ...last, current: id, turn: last.turn + 1 }
  if (id === last.current) return next
  return say(
    next,
    `${describeTab(last.tabs[index].view)}. Tab ${index + 1} of ${last.tabs.length}.`
  )
}

function needsUser(workspace: Workspace, tab: TabState): boolean {
  if (tab.id === workspace.current) return false
  return tab.hasUnseenEnd || progressOf(tab.view) === 'needsUser'
}

function attend(last: Workspace): Workspace {
  const { tabs, current } = last
  const index = tabs.findIndex(({ id }) => id === current)
  const others = [...tabs.slice(index + 1), ...tabs.slice(0, index)]
  const next =
    others.find((tab) => needsUser(last, tab)) ?? others.find(({ view }) => isReconnecting(view))
  // The only one is where the user is.
  return goTo(last, next?.id ?? current)
}

function close(last: Workspace, id: string): Workspace {
  const tab = tabOf(last, id)
  if (!tab) return last
  if (!isConnected(tab.view)) return drop(last, id)
  return goTo(changeTab(last, id, { asksToClose: true }), id)
}

function drop(last: Workspace, id: string): Workspace {
  const index = last.tabs.findIndex((tab) => tab.id === id)
  const tabs = last.tabs.filter((tab) => tab.id !== id)
  // The window always has a place to type an address.
  if (tabs.length === 0) return change({ ...last, tabs }, { type: 'open' })
  const next = id === last.current ? tabs[Math.min(index, tabs.length - 1)].id : last.current
  return goTo({ ...last, tabs }, next)
}

function show(last: Workspace, id: string, change: (last: SessionView) => SessionView): Workspace {
  const tab = tabOf(last, id)
  // A tab that was closed can still report how its session ended.
  if (!tab) return last
  const before = tab.view
  const view = change(before)
  // Such as when its host got another name.
  const isSameState = view.status === before.status && view.openFailure === before.openFailure
  const next = changeTab(last, id, {
    view,
    // That goes at once when it is the tab in use.
    hasUnseenEnd: isSameState ? tab.hasUnseenEnd : endedUnexpectedly(view),
    // The next session has nothing to search yet.
    searching: showsTerminal(view) ? tab.searching : 0,
    // There is nothing to ask any more once the session has ended by itself.
    asksToClose: tab.asksToClose && isConnected(view)
  })
  if (isSameState) return next
  if (id === last.current) {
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

/** What to say about the session that the user works in. The page says itself how it ended. */
function describeCurrent(before: SessionView, view: SessionView): string | undefined {
  const news = findNews(before, view)
  if (news?.kind === 'dropped' || news?.kind === 'connectedAgain') return news.text
  return isReconnecting(view) ? undefined : describeState(view)
}

/** What matters now about any other session: it dropped, connected again or ended, or it needs the user. */
function findNews(before: SessionView, view: SessionView): TabNews | undefined {
  const { status, hadShell } = view
  const name = nameOf(view)
  if (status?.state === 'waitingToReconnect') {
    // Once for each drop, and not at every attempt.
    return isConnected(before)
      ? { kind: 'dropped', text: announceDrop(name, status.reason) }
      : undefined
  }
  if (status?.state === 'connected' && hadShell) {
    return { kind: 'connectedAgain', text: `Connected to ${name} again.` }
  }
  if (status?.state === 'ended') return { kind: 'ended', text: describeEnd(view, status) }
  return progressOf(view) === 'needsUser'
    ? { kind: 'needsUser', text: `${name} needs you.` }
    : undefined
}

function say(last: Workspace, text: string): Workspace {
  const count = last.count + 1
  return { ...last, count, messages: [...last.messages, { id: count, text }].slice(-10) }
}
