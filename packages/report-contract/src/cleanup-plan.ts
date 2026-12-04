export const emptyPlan = { hours: '', lift: 'light', lifters: '3', liftMinutes: '', capacity: '', grabber: false, carry: false, haul: false, otherGear: false, gearNote: '', bags: '' };
export const equipmentChoices = [
  {key: 'grabber', label: 'Litter grabber', item: 'a litter grabber'},
  {key: 'carry', label: 'Cart or wheelbarrow', item: 'a cart or wheelbarrow'},
  {key: 'haul', label: 'Truck or trailer', item: 'a truck or trailer'},
] as const;
export type PlanAnswers = typeof emptyPlan;
export function planFor(a: PlanAnswers) {
  const ordinaryKnown = a.hours !== '' && Number.isFinite(Number(a.hours));
  const hours = Number(a.hours);
  const heavy = a.lift === 'two' || a.lift === 'group';
  const lifters = a.lift === 'group' ? Math.max(3, Number(a.lifters) || 3) : a.lift === 'two' ? 2 : 1;
  const capacity = Number(a.capacity) || 1;
  // Shared handling is elapsed time for everyone on the lift. Adding a cleaner
  // can shorten only the ordinary work that can be done in parallel.
  const sharedHours = heavy ? Number(a.liftMinutes) / 60 : 0;
  const hoursAvailable = 8 - sharedHours;
  const workers = hoursAvailable > 0 ? Math.min(Math.ceil(hours / hoursAvailable), capacity) : 1;
  const people = Math.max(1, workers, lifters);
  const parallel = Math.min(people, capacity);
  const unresolved = hours > 8 && a.capacity === '';
  const knownTime = ordinaryKnown && (!heavy || a.liftMinutes !== '') && !unresolved;
  const minutes = knownTime ? Math.ceil((hours * 60 / parallel + (heavy ? Number(a.liftMinutes) : 0)) / 5) * 5 : null;
  return {people, minutes};
}

export function readPlan(value: unknown): PlanAnswers {
  const result = { ...emptyPlan };
  if (!value || typeof value !== 'object') return result;
  for (const [key, initial] of Object.entries(emptyPlan)) {
    const input = (value as Record<string, unknown>)[key];
    if (typeof initial === 'boolean') Object.assign(result, { [key]: input === true });
    else if (typeof input === 'string') Object.assign(result, { [key]: input.slice(0, key === 'gearNote' ? 80 : 8) });
  }
  return result;
}

export function reportPlanAnswers(value: unknown): PlanAnswers {
  const a = readPlan(value);
  if (a.lift !== 'group') a.lifters = emptyPlan.lifters;
  if (a.lift === 'light') a.liftMinutes = '';
  if (+a.hours <= 8 && (a.lift === 'light' || !Number(a.hours))) a.capacity = '';
  if (!a.otherGear) a.gearNote = '';
  return a;
}

export function planError(a: PlanAnswers) {
  const count = (s: string, min: number, max: number) => /^\d+$/.test(s) && +s >= min && +s <= max;
  if (a.hours && (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(a.hours) || +a.hours > 999)) return 'Enter up to 999 hours, or leave time blank.';
  if (a.lift === 'group' && !count(a.lifters, 3, 99)) return 'Enter the number needed for the lift (3–99).';
  if (a.lift !== 'light' && a.liftMinutes && !count(a.liftMinutes, 1, 9999)) return 'Enter whole minutes for the shared lift.';
  if ((+a.hours > 8 || (a.lift !== 'light' && a.capacity)) && !count(a.capacity, 1, 99)) return 'Enter how many can work at the same time (1–99).';
  if (a.bags && !count(a.bags, 0, 9999)) return 'Enter a whole number of bags, or leave it blank.';
  if (a.otherGear && !a.gearNote.trim()) return 'Name the other equipment needed.';
  return '';
}

export function cleanupEstimate(value?: unknown) {
  const a = reportPlanAnswers(value);
  const {people, minutes} = planFor(a);
  const gear = [a.grabber && 'Grabber', a.carry && 'Cart', a.haul && 'Truck', a.otherGear && a.gearNote.trim()].filter((x): x is string => Boolean(x));
  const duration = minutes === null ? '' : minutes === 0 ? '0 min' : [Math.floor(minutes / 60) && Math.floor(minutes / 60) + ' hr', minutes % 60 && minutes % 60 + ' min'].filter(Boolean).join(' ');
  const head = [people + (people === 1 ? ' person' : ' people'), duration].filter(Boolean).join(' · ');
  const compact = gear[0]?.length > 14 ? gear.length + (gear.length === 1 ? ' item' : ' items') : (gear[0] || '') + (gear.length > 1 ? ' +' + (gear.length - 1) : '');
  const severity = people === 1 ? 'Low' : people === 2 ? 'Medium' : 'High';
  return { people, minutes, gear, bags:a.bags, severity, label: [head, compact].filter(Boolean).join(' · '), full: [head, ...gear].filter(Boolean).join(' · ') } as const;
}
export const liftOptions = [['light','No'], ['two','2 to lift'], ['group','3+ to lift']] as const;

type TextKey = { [K in keyof PlanAnswers]: PlanAnswers[K] extends string ? K : never }[keyof PlanAnswers];
export type PlanField =
  | { kind: 'input'; key: TextKey; title: string; hint?: string; mode: 'decimal' | 'numeric' | 'text'; limit: number }
  | { kind: 'lift' | 'equipment'; title: string };

export function planFields(a: PlanAnswers, equipment: boolean): PlanField[] {
  if (equipment) {
    const fields: PlanField[] = [{kind: 'equipment', title: 'What equipment would help?'}];
    if (a.otherGear) fields.push({kind: 'input', key: 'gearNote', title: 'Other equipment needed', mode: 'text', limit: 80});
    fields.push({kind: 'input', key: 'bags', title: 'How many trash bags might it fill?', hint: 'Optional. Count bagged litter only.', mode: 'numeric', limit: 4});
    return fields;
  }
  const fields: PlanField[] = [
    {kind: 'input', key: 'hours', title: 'How many hours of ordinary pickup for one person?', hint: 'Estimate cleaning time. Count shared lifts separately below.', mode: 'decimal', limit: 6},
    {kind: 'lift', title: 'Does anything need people to lift it together?'},
  ];
  if (a.lift === 'group') fields.push({kind: 'input', key: 'lifters', title: 'How many people are needed for the lift?', mode: 'numeric', limit: 2});
  if (a.lift !== 'light') fields.push({kind: 'input', key: 'liftMinutes', title: 'How many minutes of shared lifting?', mode: 'numeric', limit: 4});
  if (+a.hours > 8 || (a.lift !== 'light' && +a.hours > 0)) fields.push({kind: 'input', key: 'capacity', title: 'How many could pick up ordinary litter at the same time?', hint: 'Count independent work areas. Choose 1 for multiple visits by one cleaner.', mode: 'numeric', limit: 2});
  return fields;
}
export const gearOptions = [...equipmentChoices, { key: 'otherGear', label: 'Other equipment' }] as const;

// One-tap size (Dec 4, 2026). Reporters answer how much litter is there in bags; the app
// works out people and time. Answers are stored as the existing Low / Medium / High
// severity so older app versions, filters and links keep working.
export const SIZE_CHOICES = [
  { level: 'Low', amount: '1–2 bags', people: 1, minutes: 30, time: '~30 min' },
  { level: 'Medium', amount: '3–5 bags', people: 2, minutes: 60, time: '~1 hr' },
  { level: 'High', amount: '6+ bags', people: 3, minutes: 120, time: '2+ hr' },
] as const;
export type SizeLevel = (typeof SIZE_CHOICES)[number]['level'];
// Bulky items need a truck and two people to lift, whatever the bag count.
export const HEAVY_LITTER = ['Furniture', 'Tires', 'Construction debris'] as const;

export function needsTruck(litterTypes?: readonly (string | null | undefined)[] | null) {
  return (litterTypes ?? []).some(type => HEAVY_LITTER.some(heavy => heavy.toLowerCase() === type?.trim().toLowerCase()));
}

export function sizeChoice(severity?: string | null) {
  const index = SIZE_CHOICES.findIndex(choice => choice.level.toLowerCase() === severity?.trim().toLowerCase());
  return SIZE_CHOICES[Math.max(0, index)];
}

export type CleanupEstimate = {
  people: number; minutes: number | null; gear: readonly string[]; bags: string;
  severity: SizeLevel; label: string; full: string;
};

export function sizeEstimate(severity?: string | null, litterTypes?: readonly (string | null | undefined)[] | null): CleanupEstimate {
  const choice = sizeChoice(severity);
  const heavy = needsTruck(litterTypes);
  const people = heavy ? Math.max(choice.people, 2) : choice.people;
  const head = (choice.level === 'High' ? '3+ people' : people === 1 ? '1 person' : `${people} people`) + ' · ' + choice.time;
  const gear = heavy ? ['Truck'] : [];
  const label = [head, ...gear].join(' · ');
  return { people, minutes: choice.minutes, gear, bags: '', severity: choice.level, label, full: label };
}

/** True when a saved cleanup_plan holds real planner answers (not an empty default). */
export function hasPlanAnswers(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const a = readPlan(value);
  return a.hours !== '' || a.lift !== 'light' || a.grabber || a.carry || a.haul || a.otherGear || a.bags !== '';
}

/** The estimate shown to browsers: a saved planner estimate when one exists, otherwise the one-tap size. */
export function reportEstimate(report: { plan?: unknown; severity?: string | null; litterTypes?: readonly (string | null | undefined)[] | null }): CleanupEstimate {
  return hasPlanAnswers(report.plan) ? cleanupEstimate(report.plan) as CleanupEstimate : sizeEstimate(report.severity, report.litterTypes);
}
