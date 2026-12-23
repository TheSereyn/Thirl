import styles from './KeyDetails.module.css'

/** Names and values about a host's key, such as its fingerprint. */
export function KeyDetails({ details }: { details: [string, string][] }): React.JSX.Element {
  return (
    <dl className={styles.details}>
      {details.map(([name, value]) => (
        <div key={name + value} className={styles.detail}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
