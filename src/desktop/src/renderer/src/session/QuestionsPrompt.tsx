import { useRef, useState } from 'react'
import type {
  HostQuestion,
  KeyResult,
  RefusedPassword,
  SavedPasswordProblem
} from '../../../shared/session'
import { PrimaryButton } from '../controls/PrimaryButton'
import { SaveBox, type SaveChoice, type SaveOffer } from '../vault/SaveBox'
import { describeSavedPassword } from '../vault/words'
import { Prompt } from './Prompt'
import styles from './QuestionsPrompt.module.css'
import { describeKey } from './words'

interface QuestionsPromptProps {
  address: string
  /** What the host says about its questions. Can be empty. */
  instruction: string
  questions: HostQuestion[]
  /** The host refused the last answers. */
  again: boolean
  /** Why the saved password did not do, if the host has one. */
  savedPassword?: SavedPasswordProblem
  /** The session had a shell, and dropped. See Prompt. */
  afterDrop: boolean
  /** The saved password that the host refused. */
  refusedPassword?: RefusedPassword
  /** Why the key file did not do, if the host has one and the user does not know yet. */
  keyResult?: KeyResult
  /** Set to offer to save the password. */
  save?: SaveOffer
  onAnswer: (answers: string[], save: SaveChoice) => void
  onCancel: () => void
}

/**
 * Asks what the host asks, such as a one-time code. The words of the host stand apart from those of
 * Thirl, because a host can write anything there.
 */
export function QuestionsPrompt(props: QuestionsPromptProps): React.JSX.Element {
  const {
    address,
    instruction,
    questions,
    again,
    savedPassword,
    refusedPassword,
    keyResult,
    afterDrop,
    save,
    onAnswer,
    onCancel
  } = props
  const fields = useRef<HTMLDivElement>(null)
  const firstField = useRef<HTMLInputElement>(null)
  const [choice, setChoice] = useState<SaveChoice>(save?.start ?? 'none')

  const about = savedPassword && describeSavedPassword(savedPassword, refusedPassword?.name)
  const problem = again ? 'The host did not accept that. Try again.' : undefined
  const notice = about ?? problem ?? (keyResult && describeKey(keyResult))

  const submit = (): void => {
    if (!fields.current) return
    const inputs = [...fields.current.querySelectorAll('input')]
    const answers = inputs.map((input) => input.value)
    // Read once and cleared, so that the page keeps no copy.
    inputs.forEach((input) => (input.value = ''))
    onAnswer(answers, choice)
  }

  return (
    <Prompt
      title="Sign in"
      field={firstField}
      // Whoever got it wrong was answering, and not typing for a shell.
      afterDrop={afterDrop && !again}
      actions={
        <>
          <PrimaryButton>Answer</PrimaryButton>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </>
      }
      onSubmit={submit}
      onCancel={onCancel}
    >
      {notice && <p role="alert">{notice}</p>}
      <p>These are the words of {address}, not of Thirl. Your answers go to that host only.</p>
      <div ref={fields} className={`stack ${styles.host}`}>
        {instruction && <p className={styles.words}>{instruction}</p>}
        {questions.map(({ text, isVisible }, index) => (
          <label key={index} className="stack">
            <span className={styles.words}>{text || `Question ${index + 1} has no text`}</span>
            <input
              ref={index === 0 ? firstField : undefined}
              type={isVisible ? 'text' : 'password'}
              autoCapitalize="off"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        ))}
      </div>
      {save && <SaveBox offer={save} choice={choice} onChoice={setChoice} />}
    </Prompt>
  )
}
