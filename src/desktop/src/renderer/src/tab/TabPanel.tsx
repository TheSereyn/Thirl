import { memo, useCallback, useEffect, useEffectEvent, useRef } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import type { SavedHost } from '../../../shared/hosts'
import type { Destination } from '../../../shared/session'
import type { HostTask } from '../hosts/HostDialogs'
import type { Change } from '../hosts/useHosts'
import { titleOf } from '../hosts/words'
import { ChangedKeyPrompt } from '../session/ChangedKeyPrompt'
import { ControlLineButtons } from '../session/ControlLineButtons'
import { EndedNotice } from '../session/EndedNotice'
import { HostKeyPrompt } from '../session/HostKeyPrompt'
import { ProtectionBadge } from '../session/ProtectionBadge'
import { PasteNotice } from '../session/PasteNotice'
import { useAllowOlder } from '../session/useAllowOlder'
import { OlderAlgorithmsHelp } from '../session/OlderAlgorithmsHelp'
import { PermissionHelp } from '../session/PermissionHelp'
import { NewSession } from '../session/NewSession'
import { PassphrasePrompt } from '../session/PassphrasePrompt'
import { PasswordPrompt } from '../session/PasswordPrompt'
import { QuestionsPrompt } from '../session/QuestionsPrompt'
import { QuickConnect } from '../session/QuickConnect'
import { SessionNotice } from '../session/SessionNotice'
import { ReconnectNotice } from '../session/ReconnectNotice'
import {
  destinationOf,
  isNotEncrypted,
  isReconnecting,
  linkedTo,
  type LinkedDestination,
  showsTerminal,
  usesEarlierDetails,
  type SessionView
} from '../session/sessionView'
import { UsernamePrompt } from '../session/UsernamePrompt'
import { useSession } from '../session/useSession'
import { describeEnd, describeKey, describeOpenFailure, describeState } from '../session/words'
import { isBreakKey } from '../terminal/keys'
import { TerminalView } from '../terminal/TerminalView'
import { nameId, type TabState, type WorkspaceAction } from '../workspace/workspace'
import { SavePasswordPrompt } from '../vault/SavePasswordPrompt'
import { SavedPasswordPrompt } from '../vault/SavedPasswordPrompt'
import { UnlockPrompt } from '../vault/UnlockPrompt'
import { useTypedPassword } from '../vault/useTypedPassword'
import { ClosePrompt } from './ClosePrompt'
import { SearchButton } from './SearchButton'
import styles from './TabPanel.module.css'
import { TabTurn, useTabFocus } from './tabFocus'
import { useSavedChanges } from './useSavedChanges'

interface TabPanelProps {
  tab: TabState
  /** Not 0 while this tab shows. See TabTurn. */
  turn: number
  engine: EngineStatus
  forScreenReader: boolean
  /** The host that the session belongs to, as it is saved now. */
  saved: SavedHost | undefined
  /** How many saved hosts have the same saved password, with this one. */
  sharing: number
  /** The session is not that of a saved host, and can become that. */
  canSave: boolean
  onTask: (task: HostTask) => void
  /** Shows the saved hosts after a change made here. */
  onHosts: (change: Change) => Change
  dispatch: (action: WorkspaceAction) => void
  /** The user wants the focus out of the terminal. */
  onLeave: () => void
}

/**
 * One session, with its own terminal, prompts and notices. The terminal lives as long as the tab, also while another
 * one shows, so that it loses no output.
 */
export const TabPanel = memo(function TabPanel(props: TabPanelProps): React.JSX.Element {
  const { tab, turn, engine, forScreenReader, saved, sharing, canSave } = props
  const { onTask, onHosts, dispatch, onLeave } = props
  const { id, view, connectTo, searching, asksToClose } = tab
  const { address, status, openFailure } = view
  const onView = useCallback(
    (change: (last: SessionView) => SessionView) => dispatch({ type: 'view', tab: id, change }),
    [dispatch, id]
  )
  const say = useCallback((text: string) => dispatch({ type: 'say', text }), [dispatch])
  const session = useSession(onView, say)
  const { attach, open, answerHostKey, answerPassword, end } = session

  useSavedChanges(view, saved, session)

  // The address that is still the one of the saved host stays its session.
  const connectTyped = (typed: Destination): void => {
    const isSame = typed.kind === view.kind && typed.address.trim() === address
    const { host } = view
    // As it is saved now, because the user can have changed it since. But not if it is another place now.
    const isStill = saved?.kind === view.kind && saved.address.trim() === address
    const known = destinationOf(isStill ? saved : view)
    open(isSame && host ? { ...known, ...typed, host } : typed)
  }

  const connect = useEffectEvent((destination: LinkedDestination) => {
    dispatch({ type: 'connecting', tab: id })
    session.replace(destination)
  })
  useEffect(() => {
    if (!connectTo) return
    // Later, because React can take the terminal away and make it again at first.
    const timer = setTimeout(() => connect(connectTo))
    return () => clearTimeout(timer)
  }, [connectTo])

  const isEarlier = usesEarlierDetails(view, saved)
  /** The changed details of a saved host count from its next session on. */
  const reconnect = (): void => {
    if (saved && isEarlier) session.replace(linkedTo(saved))
    else session.reconnect()
  }

  const live = status && status.state !== 'ended'
  const connected = status?.state === 'connected'
  const problem =
    status?.state === 'ended' ? describeEnd(view, status) : describeOpenFailure(openFailure)
  const allowOlder = useAllowOlder({ view, saved, session, onHosts })
  // Not for details that the host had before, because the next session does not use them.
  const needsOlder = status?.state === 'ended' && status.olderAlgorithms?.length && !isEarlier
  const help = needsOlder ? (
    <OlderAlgorithmsHelp hostTitle={saved && titleOf(saved)} onAllow={allowOlder} />
  ) : (
    status?.state === 'ended' && status.portGroup && <PermissionHelp group={status.portGroup} />
  )
  const canBreak = connected && status.canBreak
  const noUsername = openFailure === 'missingUsername'
  const showTerminal = showsTerminal(view)
  // The output of a session that ended stays readable until the next one starts elsewhere.
  const reconnecting = isReconnecting(view)
  const isOver = showTerminal && !connected && !reconnecting

  const typed = useTypedPassword({ view, saved, sharing, session, onHosts, say })
  const asksToSave = typed.asks && !asksToClose

  const sendBreak = (): void => {
    session.sendBreak(() => say('Sent a break.'))
    // From the button back to the terminal.
    dispatch({ type: 'return' })
  }

  return (
    <TabTurn value={turn}>
      <div
        id={id}
        className={styles.panel}
        role="tabpanel"
        aria-labelledby={nameId(id)}
        hidden={!turn}
        // Before the terminal, which would send the key to the host.
        onKeyDownCapture={(event) => {
          if (!canBreak || asksToClose || !isBreakKey(event.nativeEvent)) return
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) sendBreak()
        }}
        onClick={({ currentTarget }) => {
          // Not while the user selects text, such as a fingerprint, because the focus would end that.
          const hasFocus = currentTarget.contains(document.activeElement)
          if (!hasFocus && getSelection()?.isCollapsed) dispatch({ type: 'return' })
        }}
      >
        <header className={styles.bar}>
          {live ? (
            <>
              <span className={styles.state}>{describeState(view)}</span>
              {isEarlier && (
                <span
                  className={styles.earlier}
                  title="The host was changed after this session started. The changes apply to its next session."
                >
                  Uses earlier details
                </span>
              )}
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
                <ControlLineButtons lines={status.controlLines} onSwitch={session.setControlLine} />
              )}
              {canSave && (connected || reconnecting) && (
                <button
                  onClick={() =>
                    onTask({ type: 'save', session: destinationOf(view), onSaved: session.link })
                  }
                >
                  Save host
                </button>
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
                onConnect={connectTyped}
              />
            </>
          ) : (
            <span className={styles.state}>
              {address ? `Not connected to ${address}` : 'Not connected'}
            </span>
          )}
          {showTerminal && <SearchButton onClick={() => dispatch({ type: 'search' })} />}
        </header>
        {isOver && (
          <EndedNotice
            key={view.step}
            reason={problem ?? ''}
            engine={engine}
            urgent={turn > 0}
            takesFocus={!searching}
            changedTo={isEarlier ? saved?.address : undefined}
            onReconnect={reconnect}
          />
        )}
        {connected && view.paste && view.line && (
          <PasteNotice
            progress={view.paste}
            wait={view.line.pasteWaitMilliseconds}
            onWait={session.setPasteWait}
            onStop={session.stopPaste}
            onLeave={() => dispatch({ type: 'return' })}
          />
        )}
        {typed.notice && (
          <SessionNotice
            label="Password"
            text={typed.notice}
            takesFocus={false}
            onSubmit={() => {
              typed.dismiss()
              // The button has gone, so the focus goes back to the terminal.
              dispatch({ type: 'return' })
            }}
          >
            <button>Close</button>
          </SessionNotice>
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
            tabShown={turn > 0}
            hidden={!showTerminal}
            covered={asksToClose || !!asksToSave}
            active={connected}
            searching={searching}
            onSearchEnd={() => dispatch({ type: 'endSearch', tab: id })}
            forScreenReader={forScreenReader && turn > 0}
            onScreen={attach}
            onLeave={onLeave}
          />
          {status?.state === 'connecting' && !reconnecting && <Connecting />}
          {asksToClose && (
            <ClosePrompt
              address={address}
              onClose={() => dispatch({ type: 'confirm', tab: id })}
              onKeep={() => dispatch({ type: 'keep', tab: id })}
            />
          )}
          {typed.asks && asksToSave && (
            <SavePasswordPrompt
              address={address}
              vault={typed.asks}
              afterDrop={view.hadShell === true}
              onRefused={typed.refresh}
              onGiveUp={typed.giveUp}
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
            <NewSession
              engine={engine}
              destination={view}
              help={help}
              problem={problem}
              onConnect={connectTyped}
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
          {status?.state === 'awaitingUnlock' && (
            <UnlockPrompt
              key={view.step}
              address={address}
              afterDrop={view.hadShell === true}
              onSkip={session.skipSavedPassword}
            />
          )}
          {status?.state === 'awaitingSavedPassword' && (
            <SavedPasswordPrompt
              key={view.step}
              address={address}
              question={status.question}
              afterDrop={view.hadShell === true}
              onUse={session.useSavedPassword}
              onSkip={session.skipSavedPassword}
            />
          )}
          {status?.state === 'awaitingPassphrase' && (
            <PassphrasePrompt
              key={view.step}
              address={address}
              keyFile={view.keyFile ?? ''}
              again={status.again}
              afterDrop={view.hadShell === true}
              onAnswer={session.answerPassphrase}
              onCancel={end}
            />
          )}
          {status?.state === 'awaitingPassword' && (
            <PasswordPrompt
              key={view.step}
              address={address}
              again={status.again}
              savedPassword={status.savedPassword}
              refusedPassword={status.refusedPassword}
              aboutKey={status.keyResult && describeKey(status.keyResult, view.agent)}
              afterDrop={view.hadShell === true}
              save={typed.offer(status)}
              onAnswer={(password, save) => {
                typed.onAnswer(status, save)
                answerPassword(password, save !== 'none')
              }}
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
              savedPassword={status.savedPassword}
              refusedPassword={status.refusedPassword}
              aboutKey={status.keyResult && describeKey(status.keyResult, view.agent)}
              afterDrop={view.hadShell === true}
              save={status.canSavePassword ? typed.offer(status) : undefined}
              onAnswer={(answers, save) => {
                if (status.canSavePassword) typed.onAnswer(status, save)
                session.answerQuestions(answers, save !== 'none')
              }}
              onCancel={end}
            />
          )}
        </div>
      </div>
    </TabTurn>
  )
})

/** Holds the focus while there is nothing to type, so that it does not go back to the start of the window. */
function Connecting(): React.JSX.Element {
  const place = useRef<HTMLDivElement>(null)
  useTabFocus(place)
  return <div ref={place} className={styles.connecting} tabIndex={-1} />
}
