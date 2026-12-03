import { LITTER_OPTIONS } from './report';

const key = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
const presetNames = new Map<string, string>();
for (const name of LITTER_OPTIONS) {
  const plural = key(name);
  presetNames.set(plural, name);
  if (plural.endsWith('s') && !plural.endsWith('debris')) presetNames.set(plural.slice(0, -1), name);
}

// The shared saved-draft format allows 32 selections of up to 100 characters.
export const MAX_CUSTOM_LITTER_TAGS = 32 - LITTER_OPTIONS.length;
export const MAX_LITTER_TAG_LENGTH = 100;
export function presetLitterTag(text = '') {
  return presetNames.get(key(text));
}
export function litterTagName(text = '') {
  return presetLitterTag(text) ?? text.trim().replace(/\s+/g, ' ');
}
export function customLitterTags(selected: string[] = []) {
  return selected.filter(label => !LITTER_OPTIONS.some(preset => preset === label));
}
export function addPendingLitterTag<T extends { types: string; selectedTypes: string[] }>(draft: T): T {
  const name = litterTagName(draft.types);
  // Long descriptions from older reports stay in their original free-text field.
  if (!name || name.length > MAX_LITTER_TAG_LENGTH) return draft;
  const selected = draft.selectedTypes ?? [];
  const exists = selected.some(tag => sameLitterTag(tag, name));
  if (!exists && selected.length >= 32) return draft;
  return { ...draft, types: '', selectedTypes: exists ? selected : [...selected, name] };
}
export function sameLitterTag(left: string, right: string) {
  return key(litterTagName(left)) === key(litterTagName(right));
}
export function litterTagQuery(tag: string) {
  return 'Litter: ' + tag.trim();
}
