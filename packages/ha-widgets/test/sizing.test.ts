import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildView, buttonsFit, cellDp, headerPlan, listPlan, newConfig, sizeClassOf, tilePlan, valueSize } from '../src/index.ts';
import { iconPath } from '../src/icons.ts';
import { WidgetView } from '../src/react/index.ts';
import type { CellSize, EntityState, WidgetConfig, WidgetContext } from '../src/types.ts';

const context: WidgetContext = { now: Date.UTC(2026, 3, 14, 10, 0, 0), locale: 'en-GB', temperatureUnit: '°C' };
const state = (entity_id: string, value: string, attributes: Record<string, unknown> = {}): EntityState => ({ entity_id, state: value, attributes });
const config = (type: string, entities: string[]): WidgetConfig => newConfig(type, entities);
const parts = { title: 'Kitchen', subtitle: false, value: '70%', unit: '', detail: false, progress: false, controls: 0, toggle: false };

describe('sizing', () => {
  it('sizes cells as a phone held upright does', () => {
    expect(cellDp({ width: 1, height: 1 })).toEqual({ width: 57, height: 102 });
    expect(cellDp({ width: 2, height: 1 })).toEqual({ width: 130, height: 102 });
    expect(cellDp({ width: 4, height: 2 })).toEqual({ width: 276, height: 220 });
  });

  it('tells a one-row widget on an upright phone from a landscape strip and a two-row card', () => {
    expect(sizeClassOf(57, 102)).toBe('small');
    expect(sizeClassOf(130, 102)).toBe('short');
    expect(sizeClassOf(276, 102)).toBe('short');
    expect(sizeClassOf(276, 80)).toBe('wide');
    expect(sizeClassOf(130, 220)).toBe('medium');
    expect(sizeClassOf(276, 220)).toBe('large');
    expect(sizeClassOf(130, 338)).toBe('large');
  });

  it('makes the big text as large as fits, and no larger', () => {
    expect(valueSize('Unavailable', '', 106, 100, 48)).toBe(18);
    expect(valueSize('7', '', 250, 300, 64)).toBe(64);
    expect(valueSize('12.4', '°C', 106, 30, 48)).toBe(25);
  });

  it('shows all the buttons or none of a set, never a lone one', () => {
    expect(buttonsFit(3, 106)).toBe(2);
    expect(buttonsFit(2, 30)).toBe(0);
    expect(buttonsFit(1, 30)).toBe(0);
    expect(buttonsFit(3, 300)).toBe(3);
  });

  it('keeps three buttons in a narrow card by narrowing them', () => {
    expect(tilePlan(130, 220, { ...parts, controls: 3 }).controls).toBe(3);
  });

  it('stacks the header in narrow cards so long names get two lines', () => {
    expect(headerPlan(130, 220, 'Living room ceiling spotlights', false)).toMatchObject({ stacked: true, lines: 2 });
    expect(headerPlan(130, 220, 'Hall', false)).toMatchObject({ stacked: true, lines: 1 });
    expect(headerPlan(276, 220, 'Living room ceiling spotlights', false).stacked).toBe(false);
  });

  it('splits words over two lines when one line would be small', () => {
    expect(tilePlan(57, 102, { ...parts, value: 'Armed away' }).lines).toBe(2);
    expect(tilePlan(130, 220, { ...parts, value: 'Cotton 40° eco', controls: 2 }).lines).toBe(2);
    expect(tilePlan(276, 220, { ...parts, value: 'Cotton 40° eco', controls: 2 }).lines).toBe(1);
  });

  it('closes a list that does not fit with a count of the rest', () => {
    expect(listPlan(220, 2, false)).toEqual({ shown: 2, more: 0 });
    expect(listPlan(220, 7, false)).toEqual({ shown: 3, more: 4 });
    expect(listPlan(220, 7, true)).toEqual({ shown: 2, more: 5 });
  });
});

describe('React renderer at phone sizes', () => {
  const draw = (cfg: WidgetConfig, states: EntityState[], size: CellSize) =>
    renderToStaticMarkup(createElement(WidgetView, { view: buildView(cfg, { states: Object.fromEntries(states.map((s) => [s.entity_id, s])) }, context), size, icon: iconPath }));

  it('draws each size exactly at its dp size', () => {
    const lamp = state('light.desk', 'on', { friendly_name: 'Desk lamp', brightness: 255, supported_color_modes: ['brightness'] });
    expect(draw(config('light', ['light.desk']), [lamp], { width: 2, height: 1 })).toContain('width:130px;height:102px');
    const custom = renderToStaticMarkup(
      createElement(WidgetView, { view: buildView(config('light', ['light.desk']), { states: { 'light.desk': lamp } }, context), size: { width: 2, height: 1 }, dp: { width: 140, height: 110 }, icon: iconPath }),
    );
    expect(custom).toContain('width:140px;height:110px');
  });

  it('keeps the name beside the switch in a short row, the switch on the value line', () => {
    const plug = state('switch.coffee', 'on', { friendly_name: 'Coffee machine' });
    const html = draw(config('switch', ['switch.coffee']), [plug], { width: 2, height: 1 });
    expect(html).toContain('mhw-short');
    expect(html).toMatch(/mhw-value-line.*role="switch"/);
    expect(html).toContain('Coffee machine');
  });

  it('says a device is unavailable in the big text, not a faint footnote', () => {
    const gone = state('input_number.humidity', 'unavailable', { friendly_name: 'Target humidity' });
    const html = draw(config('number', ['input_number.humidity']), [gone], { width: 2, height: 2 });
    expect(html).toMatch(/mhw-number[^>]*>Unavailable</);
    expect(html).toContain('mhw-dim');
  });

  it('counts the rows a list has no room for', () => {
    const lights = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => state(`light.${id}`, 'on', { friendly_name: `Lamp ${id}` }));
    const html = draw(config('light', lights.map((l) => l.entity_id)), lights, { width: 2, height: 2 });
    expect(html).toContain('+3 more');
  });
});
