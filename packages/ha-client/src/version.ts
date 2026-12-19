/** Home Assistant calendar versions: 2025.6.1, 2025.10.0b3, 2025.11.0.dev0. */
export interface HaVersion {
  year: number;
  month: number;
  patch: number;
}

export function parseHaVersion(text: string | undefined | null): HaVersion | null {
  if (!text) return null;
  const match = /^(\d{4})\.(\d{1,2})(?:\.(\d+))?/.exec(text);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), patch: Number(match[3] ?? 0) };
}

export function compareHaVersions(a: HaVersion, b: HaVersion): number {
  return a.year - b.year || a.month - b.month || a.patch - b.patch;
}

export function atLeast(version: string | null | undefined, minimum: string): boolean {
  const v = parseHaVersion(version);
  const m = parseHaVersion(minimum);
  if (!v || !m) return false;
  return compareHaVersions(v, m) >= 0;
}
