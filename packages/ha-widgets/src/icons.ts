import * as mdi from '@mdi/js';

const PATHS = mdi as unknown as Record<string, string>;

/**
 * The SVG path of a Material Design Icons name ("lightbulb-on", or "mdi:lightbulb-on"), as widgets
 * name them. Unknown names get a question mark. Imports the whole icon set: keep it out of bundles
 * that don't draw widgets.
 */
export function iconPath(name: string): string {
  const bare = name.startsWith('mdi:') ? name.slice(4) : name;
  const key = `mdi${bare.replace(/(^|-)([a-z0-9])/g, (_, _dash: string, letter: string) => letter.toUpperCase())}`;
  return PATHS[key] ?? mdi.mdiHelpCircleOutline;
}
