import { memo, useCallback, useRef } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import { ChangedKeyPrompt } from '../session/ChangedKeyPrompt'
import { EndedNotice } from '../session/EndedNotice'
import { HostKeyPrompt } from '../session/HostKeyPrompt'
import { KeyExchangeBadge } from '../session/KeyExchangeBadge'
import { NewSession } from '../session/NewSession'
import { PasswordPrompt } from '../session/PasswordPrompt'
import { QuestionsPrompt } from '../session/QuestionsPrompt'
import { QuickConnect } from '../session/QuickConnect'
import type { SessionView } from '../session/sessionView'
import { UsernamePrompt } from '../session/UsernamePrompt'
import { useSession } from '../session/useSession'
import { describeEnd, describeOpenFailure, describeState } from '../session/words'
import { TerminalView } from '../terminal/TerminalView'
import { tabId, type WorkspaceAction } from '../workspace/workspace'
import { ClosePrompt } from './ClosePrompt'
import styles from './Pane.module.css'
import { PaneTurn, usePaneFocus } from './paneFocus'

interface PaneProps {
  id: string
  view: SessionView
  /** Asks the user whether to close it. */
  closing: boolean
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
  const { id, view, closing, turn, engine, forScreenReader, dispatch, onLeave } = props
  const { address, status, openFailure } = view
  const onView = useCallback(
    (change: (last: SessionView) => SessionView) => dispatch({ type: 'view', id, change }),
    [dispatch, id]
  )
  const session = useSession(onView)
  const { attach, open, answerHostKey, answerPassword, end } = session

  const live = status && status.state !== 'ended'
  const connected = status?.state === 'connected'
  const problem =
    status?.state === 'ended' ? describeEnd(address, status) : describeOpenFailure(openFailure)
  const noUsername = openFailure === 'missingUsername'
  // The output of a session that ended stays readable until the next one starts elsewhere.
  const isOver = !live && !noUsername && view.hasOutput
  const showTerminal = connected || isOver

  return (
    <PaneTurn value={turn}>
      <section
        id={id}
        className={styles.pane}
        role="tabpanel"
        aria-labelledby={tabId(id)}
        hidden={!turn}
      >
        <header className={styles.bar}>
          {live ? (
            <>
              <span className={styles.state}>{describeState(address, status)}</span>
              {connected && <KeyExchangeBadge keyExchange={status.keyExchange} />}
              <button onClick={end}>{connected ? 'End session' : 'Cancel'}</button>
            </>
          ) : noUsername ? (
            <span className={styles.state}>{address}</span>
          ) : isOver ? (
            <QuickConnect
              ready={engine.state === 'running'}
              address={address}
              autoFocus={false}
              onConnect={open}
            />
          ) : (
            <span className={styles.state}>Not connected</span>
          )}
        </header>
        {isOver && (
          <EndedNotice
            key={view.step}
            reason={problem ?? ''}
            engine={engine}
            onReconnect={session.reconnect}
          />
        )}
        <div className={styles.content}>
          <TerminalView
            tabShown={turn > 0}
            hidden={!showTerminal}
            covered={closing}
            active={connected}
            forScreenReader={forScreenReader && turn > 0}
            onScreen={attach}
            onLeave={onLeave}
          />
          {status?.state === 'connecting' && <Connecting />}
          {closing && (
            <ClosePrompt
              address={address}
              onClose={() => dispatch({ type: 'close', id, confirmed: true })}
              onKeep={() => dispatch({ type: 'keep', id })}
            />
          )}
          {noUsername && (
            <UsernamePrompt
              address={address}
              onAnswer={session.openAs}
              onCancel={session.backToAddress}
            />
          )}
          {!live && !isOver && !noUsername && (
            <NewSession engine={engine} address={address} problem={problem} onConnect={open} />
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
              onAnswer={session.answerQuestions}
              onCancel={end}
            />
          )}
        </div>
      </section>
    </PaneTurn>
  )
})

/** Holds the focus while there is nothing to type, so that it does not go back to the start of the window. */
function Connecting(): React.JSX.Element {
  const place = useRef<HTMLDivElement>(null)
  usePaneFocus(place)
  return <div ref={place} className={styles.connecting} tabIndex={-1} />
}
