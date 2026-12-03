import { cleanupSize, needsTruck } from '@litterbugs/report-contract';
import { TruckTag } from './cleanup-size';
import type { ReactNode } from 'react';

/** Shared presentation for map results and server-rendered public report cards. */
export function ReportCardContent({ photo, title, reward, funded, summary, severity, litterTypes, reporterName, timing, siteSummary }: {
  photo: ReactNode;
  title: string;
  reward: string;
  funded: boolean;
  summary: string;
  severity?: string;
  litterTypes?: string[] | null;
  reporterName?: string;
  timing: ReactNode;
  siteSummary?: ReactNode;
}) {
  const size = cleanupSize(severity);
  const truck = needsTruck({ litter_types: litterTypes });
  return <>
    {photo}
    <span className="report-result-copy">
      <strong title={title}>{title}</strong>
      {siteSummary}
      <span className={`report-result-reward${funded ? ' report-result-reward-funded' : ' report-result-reward-volunteer'}`}>{reward}</span>
      <span className="report-result-summary">{summary}</span>
      <span className="report-result-meta">
        {reporterName !== undefined ? <span className="report-result-reporter" title={`Reported by ${reporterName}`}>{reporterName}</span> : <span className={`report-result-severity severity-${size.level.toLowerCase()}`} role="img" aria-label={size.accessibleLabel + (truck ? ", Truck" : "")}><i /><span>{size.name}</span><span className="size-chip-time">· {size.time}</span>{truck && <TruckTag />}</span>}
        <span>{timing}</span>
      </span>
    </span>
  </>;
}
