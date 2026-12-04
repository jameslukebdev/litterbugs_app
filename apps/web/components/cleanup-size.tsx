import { reportEstimate } from '@litterbugs/report-contract';
import styles from './cleanup-size.module.css';

type EstimateSource = { answers?: unknown; severity?: string | null; litterTypes?: readonly string[] | null };
const estimateFor = ({ answers, severity, litterTypes }: EstimateSource) => reportEstimate({ plan: answers, severity, litterTypes });

export function CleanupPlanLine(props: EstimateSource) {
  const plan = estimateFor(props);
  return <span className={styles.planLine} data-cleanup-summary="" data-level={plan.severity} title={plan.full} aria-label={plan.full}>
    <i aria-hidden="true" /><span>{plan.label}</span>
  </span>;
}

export function CleanupSizePanel(props: EstimateSource) {
  const plan = estimateFor(props);
  return <div className={styles.detail}>
    <CleanupPlanLine {...props} />
    {plan.bags && <div className={styles.bags}>Estimated trash bags · {plan.bags}</div>}
    {plan.full !== plan.label && <details><summary>Equipment to bring</summary>{plan.gear.join(', ')}</details>}
  </div>;
}
