import type { Protection } from '../../../shared/session'
import styles from './ProtectionBadge.module.css'

/** Shows what protects the session. The words say it, and the border only repeats it. */
export function ProtectionBadge({ protection }: { protection: Protection }): React.JSX.Element {
  if (protection.kind === 'notEncrypted') {
    return (
      <span
        className={styles.badge}
        data-level="none"
        title="Anybody on the way to the host can read and change this session, including passwords."
      >
        Not encrypted
      </span>
    )
  }

  if (protection.kind === 'localSerial') {
    return (
      <span
        className={styles.badge}
        title="A cable from this computer to the device. Nothing goes over a network."
      >
        Local serial link
      </span>
    )
  }

  if (protection.olderAlgorithms.length > 0) {
    return (
      <span
        className={styles.badge}
        data-level="older"
        title={`${protection.olderAlgorithms.join(', ')}. You allowed older algorithms for the host. They are less safe than those that Thirl uses otherwise.`}
      >
        Older algorithms{' '}
        <span className={styles.name}>{protection.olderAlgorithms.join(', ')}</span>
      </span>
    )
  }

  const { name, isPostQuantum } = protection.keyExchange
  return (
    <span
      className={styles.badge}
      data-level={isPostQuantum ? 'post-quantum' : 'classical'}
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
