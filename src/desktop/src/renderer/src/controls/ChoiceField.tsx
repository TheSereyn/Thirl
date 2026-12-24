import { useLayoutEffect, useRef, useState, type RefCallback } from 'react'
import styles from './ChoiceField.module.css'
import { SelectField } from './SelectField'

/** The value of the last choice. Not a name that a choice can have. */
const other = 'other:'

interface ChoiceFieldProps {
  label: string
  hidesLabel?: boolean
  choices: string[]
  /** Empty when nothing is chosen. */
  value: string
  /** Shown while nothing is chosen. */
  placeholder?: string
  /** Asks for the text even when nothing is chosen yet, because there is nothing to choose from. */
  mustType?: boolean
  /** The name of the field for a value that is not on the list. */
  otherLabel: string
  otherLength: number
  isNumber?: boolean
  /** The id of what describes the field. */
  describedBy?: string
  isInvalid?: boolean
  /** Gets the field that the user has to fill in. */
  ref?: RefCallback<HTMLInputElement | HTMLSelectElement>
  onChange: (value: string) => void
}

/** Offers a list of values, and a field for any other. */
export function ChoiceField(props: ChoiceFieldProps): React.JSX.Element {
  const { label, hidesLabel, choices, value, placeholder, mustType, ref, onChange } = props
  /** The user is typing. What they typed so far can be on the list, and the field has to stay. */
  const [isTyping, setTyping] = useState(false)
  const isOther = isTyping || (value ? !choices.includes(value) : mustType === true)
  const select = useRef<HTMLSelectElement>(null)
  const text = useRef<HTMLInputElement>(null)

  // The value turned out not to be on the list, so the user goes on in the field that has it.
  useLayoutEffect(() => {
    if (!isOther || isTyping || document.activeElement !== select.current) return
    text.current?.focus()
    text.current?.select()
  }, [isOther, isTyping])

  const state = { 'aria-invalid': props.isInvalid, 'aria-describedby': props.describedBy }

  return (
    <>
      <SelectField
        label={label}
        hidesLabel={hidesLabel}
        ref={(element) => {
          select.current = element
          if (!isOther) ref?.(element)
        }}
        value={isOther ? other : value}
        required
        {...state}
        onChange={(event) => {
          const chosen = event.target.value
          setTyping(chosen === other)
          if (chosen !== other) onChange(chosen)
        }}
      >
        {!value && !isOther && <option value="">{placeholder}</option>}
        {choices.map((choice) => (
          <option key={choice}>{choice}</option>
        ))}
        <option value={other}>Other…</option>
      </SelectField>
      {isOther && (
        <input
          ref={(element) => {
            text.current = element
            ref?.(element)
          }}
          className={styles.other}
          aria-label={props.otherLabel}
          value={value}
          required
          {...state}
          maxLength={props.otherLength}
          inputMode={props.isNumber ? 'numeric' : 'text'}
          autoCapitalize="off"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setTyping(true)
            onChange(event.target.value)
          }}
        />
      )}
    </>
  )
}
