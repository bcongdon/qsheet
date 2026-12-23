// Preferences this browser remembers. Storage can be blocked (private windows, file:// pages); then nothing is
// remembered and the page still works.
export function readSetting(name: string): string | null {
  try {
    return localStorage.getItem(`qsheet:${name}`);
  } catch {
    return null;
  }
}

export function writeSetting(name: string, value: string) {
  try {
    localStorage.setItem(`qsheet:${name}`, value);
  } catch {}
}
