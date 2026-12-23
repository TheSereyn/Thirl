import type { KeyExchange } from '../../../shared/session'
import styles from './KeyExchangeBadge.module.css'

/** Shows how the keys of the session are protected. The words say it, and the border only repeats it. */
export function KeyExchangeBadge({ keyExchange }: { keyExchange: KeyExchange }): React.JSX.Element {
  const { name, isPostQuantum } = keyExchange
  return (
    <span
      className={styles.badge}
      data-post-quantum={isPostQuantum}
      title={
        isPostQuantum
          ? `${name}. Protected against today’s computers, and against the quantum computers of the future.`
          : `${name}. Protected against today’s computers. A future quantum computer could read a recording of it.`
      }
    >
      {isPostQuantum ? 'Post-quantum' : 'Classical'} <span className={styles.name}>{name}</span>
    </span>
  )
}
