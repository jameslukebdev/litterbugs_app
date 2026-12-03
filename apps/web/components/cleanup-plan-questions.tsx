import { gearOptions, liftOptions, planFields, type PlanAnswers } from '@litterbugs/report-contract';
import styles from './cleanup-plan-questions.module.css';

export function CleanupPlanQuestions({answers, equipment, change}: {answers: PlanAnswers; equipment: boolean; change: (value: PlanAnswers) => void}) {
  return <div className={styles.questions}>{planFields(answers, equipment).map(field => {
    if (field.kind === 'input') return <label className={styles.question} key={field.key}>
      <strong>{field.title}</strong>{field.hint && <small>{field.hint}</small>}
      <input inputMode={field.mode} maxLength={field.limit} value={answers[field.key]} placeholder="—"
        onChange={event => change({...answers, [field.key]: event.target.value})}/>
    </label>;
    return <fieldset className={styles.choices} key={field.kind}><legend>{field.title}</legend>
      {field.kind === 'lift' ? liftOptions.map(([value, label]) => <button type="button" key={value} aria-pressed={answers.lift === value} onClick={() => change({...answers, lift:value})}>{label}</button>) :
        gearOptions.map(({key, label}) => <button type="button" key={key} aria-pressed={answers[key]} onClick={() => change({...answers, [key]:!answers[key]})}>{label}</button>)}
    </fieldset>;
  })}</div>;
}
