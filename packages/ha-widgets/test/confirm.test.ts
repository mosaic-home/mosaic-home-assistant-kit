import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { confirmationFor, confirmationOf } from '../src/index.ts';
import type { Action, View } from '../src/view.ts';

const cases = readFileSync(join(import.meta.dirname, 'confirm-cases.txt'), 'utf8')
  .split(/\r?\n/)
  .filter((line) => line && !line.startsWith('#'));

describe('ask before acting', () => {
  it.each(cases)('%s', (line) => {
    const [kind, domain, service, text, name, label, question, button] = line.split('|') as [string, string, string, string, string, string, string, string];
    const action = { kind, domain, service, text } as unknown as Action;
    expect(confirmationOf(action, name, label || undefined)).toEqual(question === '-' ? null : { question, button });
  });

  it('names a row by its title, a button by its label and the rest by the widget', () => {
    const on = (): Action => ({ kind: 'service', domain: 'light', service: 'turn_on' });
    const [main, button, row] = [on(), on(), on()];
    const view: View = {
      type: 'light',
      layout: 'list',
      status: 'ok',
      title: 'Lights',
      icon: 'lightbulb',
      tone: 'on',
      tap: main,
      controls: [{ id: 'up', icon: 'plus', label: 'Brighter', action: button }],
      rows: [{ id: 'light.desk', title: 'Desk lamp', action: row }],
    };
    expect(confirmationFor(view, main)?.question).toBe('Turn on Lights?');
    expect(confirmationFor(view, button)?.question).toBe('Brighter Lights?');
    expect(confirmationFor(view, row)?.question).toBe('Turn on Desk lamp?');
  });
});
