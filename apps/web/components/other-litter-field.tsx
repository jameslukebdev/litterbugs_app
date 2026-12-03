import { useId, type Dispatch, type SetStateAction } from 'react';
import { addPendingLitterTag, customLitterTags, litterTagName, presetLitterTag, MAX_CUSTOM_LITTER_TAGS, MAX_LITTER_TAG_LENGTH, type ReportDraft } from '@litterbugs/report-contract';
import styles from './report-wizard.module.css';

export function OtherLitterField({ draft, setDraft }: { draft: ReportDraft; setDraft: Dispatch<SetStateAction<ReportDraft>> }) {
  const id = useId();
  const custom = customLitterTags(draft.selectedTypes);
  const atLimit = custom.length >= MAX_CUSTOM_LITTER_TAGS && !draft.types;
  const name = litterTagName(draft.types);
  const preset = presetLitterTag(draft.types);
  const add = () => setDraft(addPendingLitterTag);
  return <div>
    <label className="field-label" htmlFor={id}>Other type of litter</label>
    <div className={styles.tagInputRow}>
      <input id={id} placeholder="Add another type" maxLength={MAX_LITTER_TAG_LENGTH} value={draft.types} disabled={atLimit}
        onChange={event => setDraft({ ...draft, types: event.target.value })}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); add(); } }} />
      <button type="button" className="secondary-button" disabled={!name || name.length > MAX_LITTER_TAG_LENGTH} onClick={add}>{preset ? 'Use ' + preset : 'Add'}</button>
    </div>
    {custom.length > 0 && <div className={styles.customTags}>{custom.map(label =>
      <button key={label} type="button" aria-label={'Remove ' + label} onClick={() => setDraft(current => ({ ...current, selectedTypes: current.selectedTypes.filter(tag => tag !== label) }))}>{label} ×</button>
    )}</div>}
  </div>;
}
