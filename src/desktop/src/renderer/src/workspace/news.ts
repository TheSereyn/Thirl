import { describeNews, type News } from '../session/words'

/** Something that happened in a pane where the user does not work, and how to say it when nothing else did. */
export interface PaneNews {
  kind: News
  text: string
}

/** What a screen reader has not heard yet, by pane. Only the latest about each one, because that is still true. */
export type WaitingNews = ReadonlyMap<string, PaneNews>

export function addNews(waiting: WaitingNews, pane: string, news: PaneNews): WaitingNews {
  // The latest comes last.
  return new Map([...withoutNews(waiting, pane), [pane, news]])
}

export function withoutNews(waiting: WaitingNews, pane: string): WaitingNews {
  return keepNews(waiting, (id) => id !== pane)
}

export function keepNews(waiting: WaitingNews, isKept: (pane: string) => boolean): WaitingNews {
  const kept = new Map([...waiting].filter(([pane]) => isKept(pane)))
  return kept.size === waiting.size ? waiting : kept
}

/** One message for each kind, so that many sessions that drop together make no flood. */
export function gatherNews(waiting: WaitingNews): string[] {
  const kinds = Map.groupBy(waiting.values(), ({ kind }) => kind)
  return [...kinds].map(([kind, news]) =>
    news.length > 1 ? describeNews(kind, news.length) : news[0].text
  )
}
