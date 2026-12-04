import { CleanupPlanLine } from './cleanup-size';
import type { ReactNode } from 'react';

/** Shared presentation for map results and server-rendered public report cards. */
export function ReportCardContent({ reportId, answers, litterTypes, photo, title, reward, funded, summary, severity, reporterName, timing, siteSummary }: {
  reportId?: string;
  answers?: unknown;
  litterTypes?: readonly string[] | null;
  photo: ReactNode;
  title: string;
  reward: string;
  funded: boolean;
  summary: string;
  severity?: string;
  reporterName?: string;
  timing: ReactNode;
  siteSummary?: ReactNode;
}) {
  return <>
    {photo}
    <span className="report-result-copy">
      <strong title={title}>{title}</strong>
      {siteSummary}
      <span className={`report-result-reward${funded ? ' report-result-reward-funded' : ' report-result-reward-volunteer'}`}>{reward}</span>
      <span className="report-result-summary">{summary}</span>
      <span className="report-result-meta">
        {reporterName !== undefined ? <span className="report-result-reporter" title={`Reported by ${reporterName}`}>{reporterName}</span> : reportId ? <CleanupPlanLine answers={answers} severity={severity} litterTypes={litterTypes}/> : <span className="report-result-severity">{severity}</span>}
        <span>{timing}</span>
      </span>
    </span>
  </>;
}
