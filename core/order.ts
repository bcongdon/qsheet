/**
 * Adds what `order` is missing from `listed`, each after the one it follows there. For a list the user has put in
 * their own order, when the agent adds to it.
 */
export function insertMissing(order: string[], listed: string[]): string[] {
  const complete = [...order];
  for (const [index, id] of listed.entries())
    if (!complete.includes(id)) complete.splice(complete.indexOf(listed[index - 1]) + 1, 0, id);
  return complete;
}
