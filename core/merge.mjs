import { equal } from './answers.mjs';

const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const isListWithIds = (value) => Array.isArray(value) && value.every((item) => isObject(item) && item.id);
const byId = (list) => Object.fromEntries(list.map((item) => [item.id, item]));

/**
 * Combine two sets of changes to the same JSON. `base` is what both started from. Where only one side changed
 * something, that change is kept; where both did, `mine` wins. Lists of things with an `id` merge item by item, and
 * any other list counts as one value.
 */
export function mergeChanges(base, mine, theirs) {
  if (equal(mine, theirs) || equal(mine, base)) return theirs;
  if (equal(theirs, base)) return mine;
  if (isObject(mine) && isObject(theirs)) return mergeObjects(isObject(base) ? base : {}, mine, theirs);
  if (isListWithIds(mine) && isListWithIds(theirs))
    return Object.values(mergeObjects(isListWithIds(base) ? byId(base) : {}, byId(mine), byId(theirs)));
  return mine === undefined ? theirs : mine;
}

function mergeObjects(base, mine, theirs) {
  const merged = {};
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const value = mergeChanges(base[key], mine[key], theirs[key]);
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}
