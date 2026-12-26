/**
 * The question asked before a tap that changes something, for renderers that have "ask before acting" turned on.
 * Every entity and widget is treated alike. `Confirm.java` in capacitor-ha-widgets gives the same words; both are
 * checked against `test/confirm-cases.txt`.
 */
import type { Action, View } from './view.ts';

export interface Confirmation {
  question: string;
  /** The word on the button that goes ahead. */
  button: string;
}

const VERBS: Record<string, string> = {
  turn_on: 'Turn on',
  turn_off: 'Turn off',
  toggle: 'Switch',
  open_cover: 'Open',
  open_valve: 'Open',
  open: 'Open',
  close_cover: 'Close',
  close_valve: 'Close',
  close: 'Close',
  media_play: 'Play',
  media_pause: 'Pause',
  media_play_pause: 'Play or pause',
  press: 'Press',
  trigger: 'Run',
};

function verbOf(domain: string, service: string): string {
  if (service === 'turn_on' && domain === 'scene') return 'Activate';
  if (service === 'turn_on' && domain === 'script') return 'Run';
  if (Object.hasOwn(VERBS, service)) return VERBS[service]!;
  const words = service.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The question for an action on `name`, or null when it changes nothing (a redraw, opening the app).
 * `label` is a button's own word, used as the verb.
 */
export function confirmationOf(action: Action, name: string, label?: string): Confirmation | null {
  if (action.kind === 'assist') return { question: `Ask Assist: "${action.text}"?`, button: 'Ask' };
  if (action.kind !== 'service') return null;
  const verb = label || verbOf(action.domain, action.service);
  return { question: name ? `${verb} ${name}?` : `${verb}?`, button: verb };
}

/**
 * The question for one of a view's own actions (the object a renderer passes on): a button's label is its verb, a
 * row is named by its title, everything else by the widget's.
 */
export function confirmationFor(view: View, action: Action): Confirmation | null {
  const control = view.controls.find((c) => c.action === action);
  if (control) return confirmationOf(action, view.title, control.label);
  const row = view.rows?.find((r) => r.action === action);
  return confirmationOf(action, row ? row.title : view.title);
}
