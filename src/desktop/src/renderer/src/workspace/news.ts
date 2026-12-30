import { describeNews, type News } from '../session/words'

/** Something that happened in a tab where the user does not work, and how to say it when nothing else did. */
export interface TabNews {
  kind: News
  text: string
}

/** What a screen reader has not heard yet, by tab. Only the latest about each one, because that is still true. */
export type WaitingNews = ReadonlyMap<string, TabNews>

export function addNews(waiting: WaitingNews, tab: string, news: TabNews): WaitingNews {
  // The latest comes last.
  return new Map([...withoutNews(waiting, tab), [tab, news]])
}

export function withoutNews(waiting: WaitingNews, tab: string): WaitingNews {
  return keepNews(waiting, (id) => id !== tab)
}

export function keepNews(waiting: WaitingNews, isKept: (tab: string) => boolean): WaitingNews {
  const kept = new Map([...waiting].filter(([tab]) => isKept(tab)))
  return kept.size === waiting.size ? waiting : kept
}

/** One message for each kind, so that many sessions that drop together make no flood. */
export function gatherNews(waiting: WaitingNews): string[] {
  const kinds = Map.groupBy(waiting.values(), ({ kind }) => kind)
  return [...kinds].map(([kind, news]) =>
    news.length > 1 ? describeNews(kind, news.length) : news[0].text
  )
}
