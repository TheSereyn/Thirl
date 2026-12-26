import { memo, useMemo } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import { Pane } from '../pane/Pane'
import { EditorTab } from '../prototype/EditorTab'
import { Divider } from './Divider'
import { placesOf } from './layout'
import styles from './TabPanel.module.css'
import { countEnding, nameId, type TabState, type WorkspaceAction } from './workspace'

interface TabPanelProps {
  tab: TabState
  /** Not 0 while this tab shows. See PaneTurn. */
  turn: number
  engine: EngineStatus
  forScreenReader: boolean
  dispatch: (action: WorkspaceAction) => void
  /** The user wants the focus out of the terminal. */
  onLeave: () => void
}

/**
 * The panes of a tab. They lie next to each other on the page however they are arranged, so that a new
 * arrangement only changes their places. A terminal that had to move on the page would lose its scroll position.
 */
export const TabPanel = memo(function TabPanel(props: TabPanelProps): React.JSX.Element {
  const { tab, turn, engine, forScreenReader, dispatch, onLeave } = props
  const { id, panes, layout, current, closing } = tab
  const places = useMemo(() => placesOf(layout), [layout])

  return (
    <div
      id={id}
      className={styles.panel}
      role="tabpanel"
      aria-labelledby={nameId(id)}
      hidden={!turn}
    >
      {/* First, because Tab does not leave a terminal. */}
      {places.splits.map(({ split, place }) => (
        <Divider key={split.id} split={split} place={place} dispatch={dispatch} />
      ))}
      {panes.map((pane) =>
        pane.editing ? (
          <EditorTab
            key={pane.id}
            tab={id}
            editing={pane.editing}
            turn={turn}
            isClosing={!!closing}
            dispatch={dispatch}
          />
        ) : (
          <Pane
            key={pane.id}
            id={pane.id}
            tab={id}
            view={pane.view}
            start={pane.start}
            connection={pane.connection}
            title={pane.title}
            place={places.panes.get(pane.id)!}
            isSplit={panes.length > 1}
            isShown={turn > 0}
            searching={pane.searching}
            ending={closing?.pane === pane.id ? countEnding(tab) : 0}
            isTabClosing={closing?.isTab ?? false}
            turn={pane.id === current ? turn : 0}
            engine={engine}
            forScreenReader={forScreenReader}
            dispatch={dispatch}
            onLeave={onLeave}
          />
        )
      )}
    </div>
  )
})
