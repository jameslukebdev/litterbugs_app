import styles from './report-detail-fields.module.css';

type Props = {
  litter: (string | null | undefined)[];
  notes?: string[] | null;
  description?: string | null;
  additionalInformation?: string | null;
};

function distinctLabels(values: Props['litter']) {
  const labels = values.map(value => value?.trim()).filter((value): value is string => Boolean(value));
  return [...new Set(labels)];
}

export function ReportDetailFields({ litter, notes, description, additionalInformation }: Props) {
  const categories = [
    { label: 'Litter', values: distinctLabels(litter), style: styles.litter },
    { label: 'Notes', values: distinctLabels(notes ?? []), style: styles.notes },
  ].filter(group => group.values.length);
  const paragraphs = [
    { label: 'Details', value: description },
    { label: 'Additional information', value: additionalInformation },
  ].filter(field => field.value?.trim());

  if (!categories.length && !paragraphs.length) return null;
  return (
    <dl className={styles.fields}>
      {categories.map(({ label, values, style }) => (
        <div key={label} className={style}>
          <dt>{label}</dt>
          <dd><ul>{values.map(value => <li key={value}>{value}</li>)}</ul></dd>
        </div>
      ))}
      {paragraphs.map(({ label, value }) => (
        <div key={label} className={styles.description}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
