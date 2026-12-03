import { cleanupEstimate } from '@litterbugs/report-contract';
import styles from './cleanup-size.module.css';

export function CleanupPlanLine({ answers }: { answers?: unknown }) {
  const plan = cleanupEstimate(answers);
  return <span className={styles.planLine} data-cleanup-summary="" data-level={plan.severity} title={plan.full} aria-label={plan.full}>
    <i aria-hidden="true" /><span>{plan.label}</span>
  </span>;
}

export function CleanupSizePanel({ answers }: { answers?: unknown }) {
  const plan = cleanupEstimate(answers);
  return <div className={styles.detail}>
    <CleanupPlanLine answers={answers} />
    {plan.bags && <div className={styles.bags}>Estimated trash bags · {plan.bags}</div>}
    {plan.full !== plan.label && <details><summary>Equipment to bring</summary>{plan.gear.join(', ')}</details>}
  </div>;
}
