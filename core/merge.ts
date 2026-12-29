import { equal } from './answers.ts';

type JSONObject = Record<string, unknown>;
type Item = JSONObject & { id: string };

const isObject = (value: unknown): value is JSONObject =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isListWithIds = (value: unknown): value is Item[] =>
  Array.isArray(value) && value.every((item) => isObject(item) && item.id);
const byId = (list: Item[]): JSONObject => Object.fromEntries(list.map((item) => [item.id, item]));
const idsOf = (list: Item[]) => list.map((item) => item.id);

/**
 * Combine two sets of changes to the same JSON. `base` is what both started from. Where only one side changed
 * something, that change is kept; where both did, `mine` wins. Lists of things with an `id` merge item by item, and
 * any other list counts as one value.
 */
export function mergeChanges<T>(base: unknown, mine: T, theirs: T): T;
export function mergeChanges(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (equal(mine, theirs) || equal(mine, base)) return theirs;
  if (equal(theirs, base)) return mine;
  if (isObject(mine) && isObject(theirs)) return mergeObjects(isObject(base) ? base : {}, mine, theirs);
  if (isListWithIds(mine) && isListWithIds(theirs))
    return mergeLists(isListWithIds(base) ? base : [], mine, theirs);
  return mine === undefined ? theirs : mine;
}

/** Item by item, in the order of whichever side moved things: `mine` if both did. */
function mergeLists(base: Item[], mine: Item[], theirs: Item[]) {
  const merged = mergeObjects(byId(base), byId(mine), byId(theirs));
  const [first, second] = hasMoved(base, mine) ? [mine, theirs] : [theirs, mine];
  const ids = new Set([...idsOf(first), ...idsOf(second)]);
  return [...ids].flatMap((id) => (Object.hasOwn(merged, id) ? [merged[id]] : []));
}

/** Whether the items both lists have are in another order. */
function hasMoved(before: Item[], after: Item[]) {
  const shared = (list: Item[], other: Item[]) => idsOf(list).filter((id) => idsOf(other).includes(id));
  return !equal(shared(before, after), shared(after, before));
}

function mergeObjects(base: JSONObject, mine: JSONObject, theirs: JSONObject) {
  const merged: JSONObject = {};
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const value = mergeChanges(base[key], mine[key], theirs[key]);
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}
