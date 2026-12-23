import { useCallback, useRef, useState } from 'react'
import styles from './App.module.css'
import { EngineNotice } from './engine/EngineNotice'
import { useEngineStatus } from './engine/useEngineStatus'
import { ChangedKeyPrompt } from './session/ChangedKeyPrompt'
import { EndedNotice } from './session/EndedNotice'
import { HostKeyPrompt } from './session/HostKeyPrompt'
import { KeyExchangeBadge } from './session/KeyExchangeBadge'
import { PasswordPrompt } from './session/PasswordPrompt'
import { QuestionsPrompt } from './session/QuestionsPrompt'
import { QuickConnect } from './session/QuickConnect'
import { UsernamePrompt } from './session/UsernamePrompt'
import { useSession } from './session/useSession'
import { describeEnd, describeOpenFailure, describeState } from './session/words'
import { TerminalView } from './terminal/TerminalView'

export function App(): React.JSX.Element {
  const engine = useEngineStatus()
  const [forScreenReader, setForScreenReader] = useState(false)
  const bar = useRef<HTMLElement>(null)
  const session = useSession()
  const { address, status, openFailure, attach, open, answerHostKey, answerPassword, end } = session

  const live = status && status.state !== 'ended'
  const problem =
    status?.state === 'ended' ? describeEnd(address, status) : describeOpenFailure(openFailure)
  const noUsername = openFailure === 'missingUsername'
  // The output of a session that ended stays readable until the next one starts elsewhere.
  const isOver = !live && !noUsername && session.hasOutput
  const showTerminal = status?.state === 'connected' || isOver

  const leaveTerminal = useCallback(
    () => bar.current?.querySelector<HTMLElement>('button, input')?.focus(),
    []
  )

  return (
    <div className={styles.app}>
      <h1 className="visually-hidden">Thirl</h1>
      <header ref={bar} className={styles.bar}>
        {live ? (
          <>
            <span className={styles.state}>{describeState(address, status)}</span>
            {status.state === 'connected' && (
              <>
                <KeyExchangeBadge keyExchange={status.keyExchange} />
                <button
                  aria-pressed={forScreenReader}
                  onClick={() => setForScreenReader(!forScreenReader)}
                >
                  Screen reader mode
                </button>
              </>
            )}
            <button onClick={end}>{status.state === 'connected' ? 'End session' : 'Cancel'}</button>
          </>
        ) : noUsername ? (
          <span className={styles.state}>{address}</span>
        ) : (
          <QuickConnect
            ready={engine.state === 'running'}
            address={address}
            problem={isOver ? undefined : problem}
            autoFocus={!isOver}
            onConnect={open}
          />
        )}
        <span className="visually-hidden" role="status">
          {live && describeState(address, status)}
        </span>
      </header>
      {isOver && (
        <EndedNotice
          key={session.step}
          reason={problem ?? ''}
          engine={engine}
          onReconnect={session.reconnect}
        />
      )}
      <main className={styles.content}>
        <TerminalView
          hidden={!showTerminal}
          active={status?.state === 'connected'}
          forScreenReader={forScreenReader}
          onScreen={attach}
          onLeave={leaveTerminal}
        />
        {noUsername && (
          <UsernamePrompt
            address={address}
            onAnswer={session.openAs}
            onCancel={session.backToAddress}
          />
        )}
        {!live && !isOver && !noUsername && <EngineNotice status={engine} />}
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
            key={session.step}
            address={address}
            again={status.again}
            onAnswer={answerPassword}
            onCancel={end}
          />
        )}
        {status?.state === 'awaitingAnswers' && (
          <QuestionsPrompt
            key={session.step}
            address={address}
            instruction={status.instruction}
            questions={status.questions}
            again={status.again}
            onAnswer={session.answerQuestions}
            onCancel={end}
          />
        )}
      </main>
    </div>
  )
}
