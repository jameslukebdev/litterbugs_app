'use client';

import { OtherLitterField } from './other-litter-field';
import { trackParticipation, trackParticipationFailure } from '@/lib/website-analytics';
import { ReportStartPhotoImport } from './report-start-photo-import';
import { prepareBrowserPhotos } from '@/lib/prepare-browser-photo';

/* eslint-disable @next/next/no-img-element -- Blob previews and short-lived signed URLs cannot use the image optimizer. */

import { usePhotoPreviews } from '@/lib/use-photo-previews';
import { useEffect, useId, useRef, useState } from 'react';
import { IoBagHandle, IoCheckmarkCircle, IoEllipseOutline, IoChevronBack, IoChevronForward } from 'react-icons/io5';
import { ReportOptionIcon, reportOptionLabel } from './report-option-icon';
import styles from './report-wizard.module.css';

const STEP_TITLES = ['Add photos', 'Type of litter', 'How much is here?', 'Site conditions', 'Review report'] as const;
import {
  LITTER_OPTIONS, addPendingLitterTag,
  MAX_REPORT_DISTANCE_MILES,
  MAX_REPORT_NOTES_LENGTH,
  MAX_REPORT_PHOTOS,
  MAX_REPORT_TITLE_LENGTH,
  NOTE_OPTIONS,
  REPORT_STEPS,
  SIZE_CHOICES, hasPlanAnswers, planError, reportEstimate, sizeChoice,
  validateReportDraft,
  type ReportDraft,
  type Coordinates,
} from '@litterbugs/report-contract';

import type { ReportWizardSnapshot } from '@/lib/saved-report-draft';

import { Icon } from '@/components/icon';
import { ModalShell } from '@/components/modal-shell';
import { ReportLocationRecovery } from './report-location-recovery';
import { ReportLocationError, type ReportSubmissionError } from '@/lib/report-location-error';
import { formatUsd, parseContributionAmount } from '@/lib/funding';

const MAX_REPORT_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_REPORT_PHOTO_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

function reportPhotoMimeType(photo: File) {
  if (photo.type) return photo.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : photo.type.toLowerCase();
  if (/\.hei[cf]$/i.test(photo.name)) return /\.heif$/i.test(photo.name) ? 'image/heif' : 'image/heic';
  return '';
}

export function hasRequiredWebReportPhoto({
  photos,
  existingPhotoUrls,
  isEditing,
  existingPhotoCount = existingPhotoUrls.length,
}: {
  photos: File[];
  existingPhotoUrls: string[];
  isEditing: boolean;
  existingPhotoCount?: number;
}) {
  return photos.length > 0 || (isEditing && existingPhotoCount > 0);
}

export function validateWebReportPhotos(photos: File[]) {
  if (photos.length < 1) return 'Add at least one clear photo to continue.';
  if (photos.length > MAX_REPORT_PHOTOS) return `Choose no more than ${MAX_REPORT_PHOTOS} photos.`;
  if (photos.some((photo) => photo.size > MAX_REPORT_PHOTO_BYTES)) {
    return 'Use photos smaller than 5 MB each.';
  }
  if (photos.some((photo) => !ALLOWED_REPORT_PHOTO_TYPES.has(reportPhotoMimeType(photo)))) {
    return 'Use JPEG, PNG, WebP, HEIC, or HEIF photos.';
  }
  return '';
}

export function ReportWizard({
  initialDraft,
  initialState,
  onStateChange,
  onPreparePhotos,
  draftSaveMessage,
  draftSync,
  draftLocked = false,
  submissionProgress,
  isEditing,
  existingPhotoUrls = [],
  existingPhotoCount = existingPhotoUrls.length,
  fundingEnabled = false,
  coordinates,
  selectingLocation = false,
  onChangeLocation,
  onClose,
  onSubmit,
}: {
  initialDraft: ReportDraft;
  initialState?: ReportWizardSnapshot;
  draftSaveMessage?: string;
  draftSync?: React.ReactNode;
  draftLocked?: boolean;
  submissionProgress?: string;
  onStateChange?: (snapshot: ReportWizardSnapshot) => void;
  onPreparePhotos?: (selected: File[], snapshot: ReportWizardSnapshot, progress: (done: number, total: number) => void, onPrepared: (draft: ReportDraft) => void) => Promise<ReportDraft>;
  isEditing: boolean;
  existingPhotoUrls?: string[];
  existingPhotoCount?: number;
  fundingEnabled?: boolean;
  coordinates?: Coordinates;
  selectingLocation?: boolean;
  onChangeLocation?: () => void;
  onClose: () => void;
  onSubmit: (draft: ReportDraft, startingContributionCents: number | null) => Promise<ReportSubmissionError | null>;
}) {
  const [step, setStep] = useState(initialState?.step ?? 0);
  const locationHintId = useId();
  useEffect(() => {
    const stage = (['photos', 'litter_type', 'severity', 'details', 'review'] as const)[step];
    if (!isEditing && stage) trackParticipation('report', stage);
  }, [step, isEditing]);
  const [draft, setDraft] = useState<ReportDraft>(initialState?.draft ?? initialDraft);
  // One tap sets the size and replaces any earlier planner estimate on this report.
  function chooseSize(severity: ReportDraft['severity']) {
    setDraft(current => ({ ...current, severity, cleanupPlan: undefined }));
  }
  const keepsPlan = hasPlanAnswers(draft.cleanupPlan);
  const estimate = reportEstimate({ plan: draft.cleanupPlan, severity: draft.severity, litterTypes: draft.selectedTypes });
  const [saving, setSaving] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [message, setMessage] = useState('');
  const [locationError, setLocationError] = useState<ReportLocationError | null>(null);
  const [returnToReview, setReturnToReview] = useState(false);
  const [fundingChoice, setFundingChoice] = useState(initialState?.fundingChoice ?? 'none');
  const [customAmount, setCustomAmount] = useState(initialState?.customAmount ?? '');
  const wantsFunding = fundingEnabled && !isEditing && fundingChoice !== 'none';
  const contributionCents = wantsFunding
    ? parseContributionAmount(fundingChoice === 'other' ? customAmount : fundingChoice)
    : null;
  const previewUrls = usePhotoPreviews(draft.photos);
  const photoInput = useRef<HTMLInputElement>(null);
  const reviewPhotoUrls = previewUrls.length ? previewUrls : existingPhotoUrls;

  useEffect(() => { onStateChange?.({ draft, step, fundingChoice, customAmount }); }, [draft, step, fundingChoice, customAmount, onStateChange]);

  const errors = validateReportDraft(draft);
  const hasRequiredPhoto = hasRequiredWebReportPhoto({ photos: draft.photos, existingPhotoUrls, existingPhotoCount, isEditing });
  const currentCanAdvance = step === 0
    ? hasRequiredPhoto
    : step === 1
      ? !errors.types
      : step === 2
        ? keepsPlan ? !planError({...draft.cleanupPlan!, bags:'', otherGear:false}) : Boolean(draft.severity)
        : true;

  function toggleArray(field: 'selectedTypes' | 'selectedNotes', value: string) {
    setDraft((current) => ({
      ...current,
      [field]: current[field].includes(value)
        ? current[field].filter((item) => item !== value)
        : [...current[field], value],
    }));
  }

  function goToStep(target: number) {
    setDraft(current => step === 1 && target > 1 ? addPendingLitterTag(current) : current);
    setStep(target);
  }

  function next() {
    setMessage('');
    if (!currentCanAdvance) return;
    goToStep(returnToReview ? 4 : Math.min(step + 1, REPORT_STEPS.length - 1));
    setReturnToReview(false);
  }

  function editStep(nextStep: number) {
    setReturnToReview(true);
    setMessage('');
    goToStep(nextStep);
  }

  async function submit() {
    if (saving || preparing) return;
    if (!hasRequiredPhoto) {
      setStep(0);
      setMessage('Add at least one clear photo before submitting.');
      return;
    }
    if (Object.keys(errors).length) {
      setMessage('Review the required fields before submitting.');
      return;
    }
    if (wantsFunding && contributionCents == null) {
      setMessage('Choose an amount from $1 to $1,000, or select No contribution now.');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      const error = await onSubmit(draft, contributionCents);
      if (error instanceof ReportLocationError) setLocationError(error);
      else { setLocationError(null); if (error) setMessage(error); }
    } catch (error) {
      if (error instanceof ReportLocationError) { setLocationError(error); return; }
      setLocationError(null);
      if (!isEditing) trackParticipationFailure('report', 'review', 'publication_unconfirmed');
      setMessage('Your report could not be confirmed. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  async function addPhotos(selected: File[]) {
    if (saving || preparing || draftLocked) return;
    if (!selected.length) return;
    if (draft.photos.length + selected.length > MAX_REPORT_PHOTOS) { setMessage('Choose no more than 3 photos.'); return; }
    setPreparing(true); setMessage('Preparing photos…');
    try {
      const progress = (done: number, total: number) => setMessage(`Preparing photos ${done} of ${total}…`);
      if (onPreparePhotos) setDraft(await onPreparePhotos(selected, { draft, step, fundingChoice, customAmount }, progress, setDraft));
      else { const prepared = await prepareBrowserPhotos(selected, progress); setDraft(current => ({ ...current, photos: [...current.photos, ...prepared] })); }
      setMessage('');
      return true;
    } catch (error) { if (!isEditing && !onPreparePhotos) trackParticipationFailure('report', 'photos', 'photo_prepare_failed'); setMessage(error instanceof Error ? error.message : 'The photos could not be prepared.'); return false; }
    finally { setPreparing(false); }
  }

  // Keep the wizard mounted while choosing a new pin, so Files, stage, and
  // contribution choice survive. Unmount just its modal to release scroll lock.
  if (selectingLocation) return null;

  return (
    <ModalShell onClose={onClose} label={isEditing ? 'Edit litter report' : 'Create litter report'} className={`report-wizard flow-page report-flow ${styles.wizard}`} closeDisabled={saving || preparing}>
      <header className="wizard-header">
        {/* One heading per step: the step name replaces the old title plus sub-heading. */}
        <img className={styles.flowBug} src="/brand/ranks/dragonfly.svg" alt="" aria-hidden="true" width={40} height={40} />
        <h2>{STEP_TITLES[step]}{step === 3 && <span className={styles.optionalTag}>Optional</span>}</h2>
      </header>

      {!isEditing && <ReportStartPhotoImport onAdd={async files => { const added = await addPhotos(files); if (added) setStep(0); return added; }} disabled={saving || preparing || draftLocked} />}
      {draftSync}
      {draftSaveMessage && <p role="alert" className="form-error">{draftSaveMessage}</p>}
      <div className="wizard-content" key={step}><fieldset className="wizard-fields" disabled={saving || preparing || draftLocked}>
        {step === 0 && <section className="wizard-step">
          {isEditing && existingPhotoCount > 0 && <div className={styles.existingPhotos}>
            <strong>{draft.photos.length ? 'New photo set selected' : 'Existing photos will stay attached'}</strong>
            {draft.photos.length > 0 && <button type="button" onClick={() => setDraft(current => ({ ...current, photos: [] }))}>Keep existing photos instead</button>}
          </div>}
          <div className={styles.photoStage} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); void addPhotos(Array.from(event.dataTransfer.files)); }}>
            {[0, 1, 2].map(index => <div className={styles.photoSlot} key={index}>
              {reviewPhotoUrls[index] ? <>
                <img src={reviewPhotoUrls[index]} alt={`${previewUrls.length ? 'Selected' : 'Existing'} report photo ${index + 1}`} />
                {previewUrls.length > 0 && <button type="button" className={styles.removePhoto} onClick={() => setDraft(current => ({ ...current, photos: current.photos.filter((_, photoIndex) => photoIndex !== index) }))} aria-label={`Remove photo ${index + 1}`}><Icon name="close" /></button>}
              </> : <button type="button" className={styles.emptyPhoto} aria-label={`Add report photo ${index + 1}`} onClick={() => photoInput.current?.click()} disabled={saving || preparing || draftLocked}><Icon name={index === 0 ? 'image' : 'plus'} /></button>}
            </div>)}
          </div>
          <div className={styles.photoActions}>
            <label className={styles.photoAction}><Icon name="image" />Choose photos<input ref={photoInput} type="file" aria-label="Choose report photos" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" multiple disabled={draft.photos.length >= MAX_REPORT_PHOTOS || saving || preparing || draftLocked} onChange={async event => { const selected = Array.from(event.target.files ?? []); event.target.value = ''; await addPhotos(selected); }} /></label>
            <label className={`${styles.photoAction} ${styles.cameraAction}`}><Icon name="camera" />Take photo<input type="file" aria-label="Take a report photo" accept="image/*" capture="environment" disabled={draft.photos.length >= MAX_REPORT_PHOTOS || saving || preparing || draftLocked} onChange={event => { const selected = Array.from(event.target.files ?? []); event.target.value = ''; void addPhotos(selected); }} /></label>
          </div>
          <label className="field-label report-optional-title">Report title (optional)<input value={draft.title} maxLength={MAX_REPORT_TITLE_LENGTH} placeholder="Litter Report" onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
        </section>}

        {step === 1 && <section className="wizard-step">
          <div className={styles.optionGrid}>{LITTER_OPTIONS.map(option => <button type="button" className={styles.optionTile} aria-pressed={draft.selectedTypes.includes(option)} onClick={() => toggleArray('selectedTypes', option)} key={option}>{draft.selectedTypes.includes(option) ? <IoCheckmarkCircle aria-hidden="true" /> : <ReportOptionIcon label={option} />}<span>{option}</span></button>)}</div>
          <OtherLitterField draft={draft} setDraft={setDraft} />
          {errors.types && <p className="required-hint" role="alert">{errors.types}</p>}
        </section>}

        {step === 2 && <section className="wizard-step">
          <div className={styles.severityList} role="radiogroup" aria-label="How much is here?">{SIZE_CHOICES.map(({ level, amount }, index) => {
            const selected = draft.severity === level;
            const choiceEstimate = reportEstimate({ severity: level, litterTypes: draft.selectedTypes }).full;
            return <button type="button" role="radio" className={styles.severityOption} data-severity={level.toLowerCase()} aria-checked={selected} aria-label={`${amount}, ${choiceEstimate}`} onClick={() => chooseSize(level)} key={level}>
              <span className={styles.sizeBags} aria-hidden="true">{Array.from({ length: index + 1 }, (_, bag) => <IoBagHandle key={bag} />)}</span>
              <span><strong>{amount}</strong><small>{choiceEstimate}</small></span>
              {selected ? <IoCheckmarkCircle aria-hidden="true" /> : <IoEllipseOutline aria-hidden="true" />}
            </button>;
          })}</div>
        </section>}

        {step === 3 && <section className="wizard-step">
          <div className={styles.optionGrid}>{NOTE_OPTIONS.map(option => <button type="button" className={styles.optionTile} aria-pressed={draft.selectedNotes.includes(option)} onClick={() => toggleArray('selectedNotes', option)} key={option}>{draft.selectedNotes.includes(option) ? <IoCheckmarkCircle aria-hidden="true" /> : <ReportOptionIcon label={option} />}<span>{reportOptionLabel(option)}</span></button>)}</div>
          <label className="field-label">Extra details<textarea value={draft.notes} maxLength={MAX_REPORT_NOTES_LENGTH} placeholder="Add any extra details" onChange={event => setDraft({ ...draft, notes: event.target.value })} /></label>
        </section>}

        {step === 4 && <section className="wizard-step">
          <div className="review-card">
            {draft.title.trim() ? <ReviewRow label="Title" onEdit={() => editStep(0)}><strong>{draft.title.trim()}</strong></ReviewRow> : <button type="button" className={styles.addTitle} onClick={() => editStep(0)}>Add a title</button>}
            <ReviewRow label="Photos" onEdit={() => editStep(0)}>{reviewPhotoUrls.length ? <><div className="review-photos">{reviewPhotoUrls.map((url, index) => <img src={url} alt={`Report photo ${index + 1}`} key={url} />)}</div>{isEditing && previewUrls.length > 0 && existingPhotoCount > 0 && <p>These photos replace the current set when saved.</p>}</> : existingPhotoCount ? <span>{existingPhotoCount} existing photo{existingPhotoCount === 1 ? '' : 's'}</span> : <span>No photos added</span>}</ReviewRow>
            {coordinates && <section className="review-row"><div className="review-row-header"><h4>Location</h4>{!isEditing && onChangeLocation && <button type="button" disabled={saving || preparing} onClick={onChangeLocation} aria-label="Change report location">Edit</button>}</div><div className="review-row-content"><iframe className={styles.locationMap} title="Confirmed report location" src={`https://maps.google.com/maps?q=${coordinates.latitude},${coordinates.longitude}&z=15&output=embed`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" /><a className={styles.mapLink} href={`https://www.google.com/maps/search/?api=1&query=${coordinates.latitude},${coordinates.longitude}`} target="_blank" rel="noopener noreferrer">View location on map</a></div></section>}
            <ReviewRow label="Type of litter" onEdit={() => editStep(1)}><div className="chip-row">{draft.selectedTypes.map((type) => <span className="detail-chip type-chip" key={type}><ReportOptionIcon label={type} />{type}</span>)}{draft.types.trim() && <span className="detail-chip other-chip">{draft.types.trim()}</span>}</div></ReviewRow>
            <ReviewRow label="How much is here?" onEdit={() => editStep(2)}>{!keepsPlan && draft.severity && <span className={styles.reviewSeverity} data-severity={draft.severity.toLowerCase()}><IoBagHandle aria-hidden="true" />{sizeChoice(draft.severity).amount}</span>}<p>{estimate.full}</p></ReviewRow>
            <ReviewRow label="Site conditions" onEdit={() => editStep(3)}><div className="chip-row">{draft.selectedNotes.map((note) => <span className="detail-chip note-chip" key={note}><ReportOptionIcon label={note} />{reportOptionLabel(note)}</span>)}</div>{draft.notes.trim() && <p>{draft.notes.trim()}</p>}{!draft.selectedNotes.length && !draft.notes.trim() && <span>No notes added</span>}</ReviewRow>
          </div>
          {fundingEnabled && !isEditing && <section className="starting-fund-card" aria-label="Optional cleanup funding">
            <h4><img src="/brand/bugs/bee.png" alt="" aria-hidden="true" width={22} height={22} />Start the cleanup fund <span className="step-optional">Optional</span></h4>
            <div className="choice-grid" role="group" aria-label="Starting contribution">
              {[['none', 'No contribution now'], ['1', '$1'], ['5', '$5'], ['10', '$10'], ['25', '$25'], ['other', 'Other']].map(([value, label]) => (
                <button type="button" className={`choice-chip ${fundingChoice === value ? 'choice-selected' : ''}`} aria-pressed={fundingChoice === value} onClick={() => { setFundingChoice(value); setMessage(''); }} key={value}>{label}</button>
              ))}
            </div>
            {fundingChoice === 'none' && <p>Post without paying. Others can still contribute to this cleanup.</p>}
            {fundingChoice === 'other' && <label className="field-label">Starting contribution amount ($)<input value={customAmount} inputMode="decimal" maxLength={7} placeholder="1.00" onChange={(event) => setCustomAmount(event.target.value)} /></label>}
            {contributionCents != null && <dl className="funding-summary">
              <div><dt>Contribution</dt><dd>{formatUsd(contributionCents)}</dd></div>
              <div><dt>Service fee</dt><dd>Shown at checkout</dd></div>
              <div><dt>Total</dt><dd>Confirmed before payment</dd></div>
            </dl>}
            {wantsFunding && <p>You’ll confirm payment separately after the report is saved and eligible for funding.</p>}
          </section>}

        </section>}
      </fieldset>
      {/* Retry checks the original submission while its editable fields stay locked. */}
      {step === 4 && (
          <div className={styles.submitActions}>
            {locationError ? <ReportLocationRecovery reason={locationError.reason} busy={saving} onRetry={() => void submit()} onDismiss={() => setLocationError(null)} /> : <>{message
              ? <p id={locationHintId} className="form-message error-message" role="alert">{message}</p>
              : !isEditing && <p id={locationHintId} className={styles.submitHint}>To post, allow location access and be within {MAX_REPORT_DISTANCE_MILES} miles of the pin.</p>}
            <button type="button" className={`primary-button ${styles.submitButton}`} aria-describedby={message || !isEditing ? locationHintId : undefined} onClick={submit} disabled={saving || preparing || (wantsFunding && contributionCents == null)}>{saving ? submissionProgress || 'Saving report…' : isEditing ? 'Save changes' : 'Submit report'}</button></>}
          </div>
      )}</div>

      {step !== 4 && message && <p className="form-message error-message wizard-message" role="alert">{message}</p>}
      <footer className="wizard-footer">
        <button type="button" className={`secondary-button ${styles.navButton}`} aria-label={step === 0 && !returnToReview ? 'Cancel' : 'Back'} onClick={() => { if (returnToReview) { setStep(4); setReturnToReview(false); } else if (step === 0) onClose(); else goToStep(step - 1); }} disabled={saving || preparing}><IoChevronBack aria-hidden="true" />{step === 0 && !returnToReview ? 'Cancel' : 'Back'}</button>
        <div className={styles.stepProgress} aria-live="polite"><span>Step {step + 1} of {REPORT_STEPS.length}</span><div className={styles.stepDots} aria-hidden="true">{REPORT_STEPS.map((label, index) => <span key={label} data-active={index === step} />)}</div></div>
        {step < REPORT_STEPS.length - 1 ? <button type="button" className={`primary-button ${styles.navButton}`} aria-label={returnToReview ? 'Back to review' : 'Next'} onClick={next} disabled={saving || preparing || !currentCanAdvance}>{returnToReview ? 'Back to review' : 'Next'}<IoChevronForward aria-hidden="true" /></button> : <span className={styles.footerSpacer} />}
      </footer>
    </ModalShell>
  );
}

function ReviewRow({ label, onEdit, children }: { label: string; onEdit: () => void; children: React.ReactNode }) {
  return <section className="review-row"><div className="review-row-header"><h4>{label}</h4><button type="button" onClick={onEdit} aria-label={`Edit ${label.toLowerCase()}`}>Edit</button></div><div className="review-row-content">{children}</div></section>;
}
