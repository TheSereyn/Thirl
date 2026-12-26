import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  type CSSProperties
} from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import { ChangedKeyPrompt } from '../session/ChangedKeyPrompt'
import { ControlLineButtons } from '../session/ControlLineButtons'
import { EndedNotice } from '../session/EndedNotice'
import { HostKeyPrompt } from '../session/HostKeyPrompt'
import { ProtectionBadge } from '../session/ProtectionBadge'
import { PasteNotice } from '../session/PasteNotice'
import { PermissionHelp } from '../session/PermissionHelp'
import { NewSession } from '../session/NewSession'
import { PasswordPrompt } from '../session/PasswordPrompt'
import { QuestionsPrompt } from '../session/QuestionsPrompt'
import { QuickConnect } from '../session/QuickConnect'
import { ReconnectNotice } from '../session/ReconnectNotice'
import {
  isNotEncrypted,
  isReconnecting,
  showsTerminal,
  type SessionView
} from '../session/sessionView'
import { UsernamePrompt } from '../session/UsernamePrompt'
import { useSession } from '../session/useSession'
import { describeEnd, describeOpenFailure, describePane, describeState } from '../session/words'
import { isBreakKey } from '../terminal/keys'
import { TerminalView } from '../terminal/TerminalView'
import type { Place } from '../workspace/layout'
import { insetOf } from '../workspace/place'
import { PaneExtras } from '../prototype/extras'
import type { PaneState, WorkspaceAction } from '../workspace/workspace'
import { ClosePrompt } from './ClosePrompt'
import styles from './Pane.module.css'
import { PaneActions } from './PaneActions'
import { PaneHasFocus, PaneTurn, usePaneFocus } from './paneFocus'

interface PaneProps {
  id: string
  /** The id of its tab. */
  tab: string
  view: SessionView
  start?: PaneState['start']
  connection?: string
  /** Where it is in its tab. */
  place: Place
  /** Its tab has other panes. */
  isSplit: boolean
  /** Its tab is the one that shows. */
  isShown: boolean
  /** Not 0 while the user searches its output. See TerminalView. */
  searching: number
  /** How many sessions the user is asked to end here. Not 0 while a question about that lies over it. */
  ending: number
  /** That question is about the whole tab. */
  isTabClosing: boolean
  /** Not 0 while the user works in this pane. See PaneTurn. */
  turn: number
  engine: EngineStatus
  forScreenReader: boolean
  dispatch: (action: WorkspaceAction) => void
  /** The user wants the focus out of the terminal. */
  onLeave: () => void
}

/**
 * One session, with its own terminal, prompts and notices. The terminal lives as long as the pane, also
 * while another tab shows, so that it loses no output.
 */
export const Pane = memo(function Pane(props: PaneProps): React.JSX.Element {
  const { id, tab, view, place, isSplit, isShown, searching, ending, isTabClosing, turn } = props
  const { engine, forScreenReader, dispatch, onLeave } = props
  const closing = ending > 0
  const { address, status, openFailure } = view
  const onView = useCallback(
    (change: (last: SessionView) => SessionView) => dispatch({ type: 'view', id, change }),
    [dispatch, id]
  )
  const say = useCallback((text: string) => dispatch({ type: 'say', text }), [dispatch])
  const session = useSession(onView, say)
  const pane = useRef<HTMLElement>(null)
  const hasFocus = useCallback(() => !!pane.current?.contains(document.activeElement), [])
  const enter = (): void => {
    if (!turn) dispatch({ type: 'enter', pane: id })
  }
  const { attach, open, answerHostKey, answerPassword, end } = session
  const { start, connection } = props
  const extras = useContext(PaneExtras)
  const begin = useEffectEvent((destination: SessionView) => open(destination))
  useEffect(() => {
    if (start) begin(start.destination)
  }, [start])

  const live = status && status.state !== 'ended'
  const connected = status?.state === 'connected'
  const problem =
    status?.state === 'ended' ? describeEnd(view, status) : describeOpenFailure(openFailure)
  const help = status?.state === 'ended' && status.portGroup && (
    <PermissionHelp group={status.portGroup} />
  )
  const canBreak = connected && status.canBreak
  const noUsername = openFailure === 'missingUsername'
  const showTerminal = showsTerminal(view)
  // The output of a session that ended stays readable until the next one starts elsewhere.
  const reconnecting = isReconnecting(view)
  const isOver = showTerminal && !connected && !reconnecting

  const sendBreak = (): void => {
    session.sendBreak(() => say('Sent a break.'))
    // From the button back to the terminal.
    dispatch({ type: 'enter', pane: id })
  }

  return (
    <PaneTurn value={turn}>
      <PaneHasFocus value={hasFocus}>
        <section
          ref={pane}
          className={styles.pane}
          style={{ '--inset': insetOf(place) } as CSSProperties}
          role="group"
          aria-label={describePane(view)}
          data-split={isSplit}
          data-current={isSplit && turn > 0}
          onFocus={enter}
          // Before the terminal, which would send the key to the host.
          onKeyDownCapture={(event) => {
            if (!canBreak || closing || !isBreakKey(event.nativeEvent)) return
            event.preventDefault()
            event.stopPropagation()
            if (!event.repeat) sendBreak()
          }}
          onClick={() => {
            // Not while the user selects text, such as a fingerprint, because the focus would end that.
            if (!hasFocus() && getSelection()?.isCollapsed) dispatch({ type: 'enter', pane: id })
          }}
        >
          <header className={styles.bar}>
            {live ? (
              <>
                <span className={styles.state}>{describeState(view)}</span>
                {(connected || isNotEncrypted(view)) && (
                  <ProtectionBadge
                    protection={connected ? status.protection : { kind: 'notEncrypted' }}
                  />
                )}
                {canBreak && (
                  <button
                    aria-keyshortcuts="Control+Shift+B"
                    title="Ctrl+Shift+B"
                    onClick={sendBreak}
                  >
                    Send a break
                  </button>
                )}
                {connected && status.controlLines && (
                  <ControlLineButtons
                    lines={status.controlLines}
                    onSwitch={session.setControlLine}
                  />
                )}
                {connected && !connection && (
                  <button onClick={() => extras.onSave(id, view)}>Save connection</button>
                )}
                {!reconnecting && (
                  <button onClick={end}>{connected ? 'End session' : 'Cancel'}</button>
                )}
              </>
            ) : noUsername ? (
              <span className={styles.state}>{address}</span>
            ) : isOver ? (
              <>
                {isNotEncrypted(view) && <ProtectionBadge protection={{ kind: 'notEncrypted' }} />}
                <QuickConnect
                  ready={engine.state === 'running'}
                  destination={view}
                  autoFocus={false}
                  onConnect={open}
                />
              </>
            ) : (
              <span className={styles.state}>
                {address ? `Not connected to ${address}` : 'Not connected'}
              </span>
            )}
            <PaneActions pane={id} canSearch={showTerminal} isSplit={isSplit} dispatch={dispatch} />
          </header>
          {isOver && (
            <EndedNotice
              key={view.step}
              reason={problem ?? ''}
              engine={engine}
              urgent={turn > 0}
              takesFocus={!searching}
              onReconnect={session.reconnect}
            />
          )}
          {connected && view.paste && view.line && (
            <PasteNotice
              progress={view.paste}
              wait={view.line.pasteWaitMilliseconds}
              onWait={session.setPasteWait}
              onStop={session.stopPaste}
              onLeave={() => dispatch({ type: 'enter', pane: id })}
            />
          )}
          {isOver && help && <div className={styles.help}>{help}</div>}
          {reconnecting && (
            <ReconnectNotice
              address={address}
              status={status}
              takesFocus={!searching}
              onReconnect={session.reconnectNow}
              onStop={session.stopRetrying}
            />
          )}
          <div className={styles.content}>
            <TerminalView
              tabShown={isShown}
              hidden={!showTerminal}
              covered={closing}
              active={connected}
              searching={searching}
              onSearchEnd={() => dispatch({ type: 'endSearch', pane: id })}
              forScreenReader={forScreenReader && turn > 0}
              onScreen={attach}
              onLeave={onLeave}
            />
            {status?.state === 'connecting' && !reconnecting && <Connecting />}
            {closing && (
              <ClosePrompt
                address={address}
                count={ending}
                isTab={isTabClosing}
                onClose={() => dispatch({ type: 'confirm', tab })}
                onKeep={() => dispatch({ type: 'keep', tab })}
              />
            )}
            {noUsername && (
              <UsernamePrompt
                address={address}
                onAnswer={session.openAs}
                onCancel={session.backToAddress}
              />
            )}
            {!live && !isOver && !noUsername && extras.StartPage && !start && (
              <extras.StartPage
                pane={id}
                engine={engine}
                view={view}
                problem={problem}
                onConnect={open}
              />
            )}
            {!live && !isOver && !noUsername && !(extras.StartPage && !start) && (
              <NewSession
                engine={engine}
                destination={view}
                help={help}
                problem={problem}
                onConnect={open}
              />
            )}
            {status?.state === 'awaitingHostKey' && (
              <HostKeyPrompt address={address} hostKey={status.hostKey} onAnswer={answerHostKey} />
            )}
            {status?.state === 'hostKeyChanged' && (
              <ChangedKeyPrompt
                address={address}
                hostKey={status.hostKey}
                trustedKeys={status.trustedKeys}
                onAnswer={answerHostKey}
              />
            )}
            {status?.state === 'awaitingPassword' && (
              <PasswordPrompt
                key={view.step}
                address={address}
                again={status.again}
                afterDrop={view.hadShell === true}
                onAnswer={answerPassword}
                onCancel={end}
              />
            )}
            {status?.state === 'awaitingAnswers' && (
              <QuestionsPrompt
                key={view.step}
                address={address}
                instruction={status.instruction}
                questions={status.questions}
                again={status.again}
                afterDrop={view.hadShell === true}
                onAnswer={session.answerQuestions}
                onCancel={end}
              />
            )}
          </div>
        </section>
      </PaneHasFocus>
    </PaneTurn>
  )
})

/** Holds the focus while there is nothing to type, so that it does not go back to the start of the window. */
function Connecting(): React.JSX.Element {
  const place = useRef<HTMLDivElement>(null)
  usePaneFocus(place)
  return <div ref={place} className={styles.connecting} tabIndex={-1} />
}
