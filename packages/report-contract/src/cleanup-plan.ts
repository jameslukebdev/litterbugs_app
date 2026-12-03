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
