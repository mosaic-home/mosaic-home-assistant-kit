import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DIAL_FILL, VALUE_STEPS, buildView, buttonsFit, cellDp, dialSweep, forecastPlan, gaugeSide, gridDp, headerPlan, launcherGrid, listPlan, nameFit, newConfig, rowName, sideHeader, sizeClassOf, smallPlan, tilePlan, valueSize } from '../src/index.ts';
import { iconPath } from '../src/icons.ts';
import { WidgetView } from '../src/react/index.ts';
import { detailRoom, peopleGrid, peopleSpacing, rowDetail, type PeopleLevel } from '../src/react/personLayout.ts';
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

  it('works out a launcher’s grid from the sizes it reports for placed widgets', () => {
    // A tablet launcher: 1×1 = 82 × 160, 2×1 = 181 × 160, 4×2 = 378 × 336.
    const grid = launcherGrid([
      { cells: { width: 1, height: 1 }, dp: { width: 82, height: 160 } },
      { cells: { width: 2, height: 1 }, dp: { width: 181, height: 160 } },
      { cells: { width: 2, height: 2 }, dp: { width: 181, height: 336 } },
      { cells: { width: 4, height: 2 }, dp: { width: 378, height: 336 } },
    ]);
    expect(grid).not.toBeNull();
    // The launcher's own 3×1 is 280 × 160.
    expect(gridDp({ width: 3, height: 1 }, grid)).toEqual({ width: 279, height: 160 });
    expect(gridDp({ width: 1, height: 2 }, grid)).toEqual({ width: 82, height: 336 });
    // One size only: the reference grid's gap is assumed.
    expect(gridDp({ width: 2, height: 2 }, launcherGrid([{ cells: { width: 1, height: 1 }, dp: { width: 82, height: 160 } }]))).toEqual({ width: 180, height: 336 });
    expect(launcherGrid([])).toBeNull();
    expect(gridDp({ width: 2, height: 1 }, null)).toEqual(cellDp({ width: 2, height: 1 }));
  });

  it('tells a tablet’s tall cell from a phone’s square one, a strip, a row and a card', () => {
    expect(sizeClassOf(57, 102)).toBe('small');
    expect(sizeClassOf(82, 160)).toBe('tall');
    expect(sizeClassOf(130, 102)).toBe('short');
    expect(sizeClassOf(276, 80)).toBe('wide');
    expect(sizeClassOf(181, 160)).toBe('medium');
    expect(sizeClassOf(130, 220)).toBe('medium');
    expect(sizeClassOf(276, 220)).toBe('large');
  });

  it('takes the big text from fixed steps, so neighbours match', () => {
    expect(valueSize('7', '', 250, 300, 57)).toBe(57);
    expect(valueSize('12.4', '°C', 106, 30, 45)).toBe(24);
    // Two values that fit slightly different continuous sizes land on the same step.
    expect(valueSize('21.5', '°C', 160, 50, 45)).toBe(valueSize('19.0', '°C', 150, 48, 45));
    for (const size of [valueSize('Unavailable', '', 106, 100, 45), valueSize('On', '', 62, 60, 28, 11)]) expect(VALUE_STEPS).toContain(size);
  });

  it('keeps every button 48 dp, showing all of a set or none, never a lone one', () => {
    expect(buttonsFit(3, 106)).toBe(2);
    expect(buttonsFit(2, 30)).toBe(0);
    expect(buttonsFit(1, 30)).toBe(0);
    expect(buttonsFit(3, 157)).toBe(3);
    expect(tilePlan(276, 220, { ...parts, controls: 3 }).controls).toBe(3);
  });

  it('leaves buttons off a card where they would shrink the state', () => {
    const light = { ...parts, detail: true, progress: true, controls: 3, toggle: true };
    expect(tilePlan(181, 160, light)).toMatchObject({ controls: 0, value: 20 });
    expect(tilePlan(276, 220, light).controls).toBe(3);
    // A wide one-row tablet cell is a row: the state with its buttons beside it.
    expect(sizeClassOf(280, 160)).toBe('short');
    expect(tilePlan(280, 160, light)).toMatchObject({ controls: 2, value: 28, bar: true });
  });

  it('puts the state and its buttons on one row in a 2×1 tablet cell, keeping the controls', () => {
    // 136 dp inside: a 73 dp header (switch row and a one-line name), 6, a 48 dp row, the 8 dp bar.
    const light = { ...parts, title: 'Living Room RGBWW Lights', value: '71%', progress: true, controls: 3, toggle: true };
    expect(tilePlan(181, 160, light)).toMatchObject({ inline: true, controls: 2, head: 1, value: 28 });
    // A short name keeps the row and its two buttons; a two-line name stays when the height allows.
    expect(tilePlan(181, 160, { ...parts, title: 'Living Room Fan', value: 'Off', controls: 2, toggle: true })).toMatchObject({ inline: true, controls: 2 });
    expect(tilePlan(181, 200, light)).toMatchObject({ inline: true, head: 2 });
    // A state of two words takes the row's two lines rather than shrinking.
    expect(tilePlan(181, 160, { ...parts, value: 'Open 10%', progress: true, controls: 3 })).toMatchObject({ inline: true, lines: 2, value: 20 });
  });

  it('gives a tall cell the icon, a readable state, the name and its switch', () => {
    expect(tilePlan(82, 160, { ...parts, value: 'On', toggle: true })).toMatchObject({ toggle: true, value: 18 });
    expect(tilePlan(82, 160, { ...parts, value: 'On' }).value).toBe(28);
    // A short tall cell drops the switch before the state; the whole cell still toggles.
    expect(tilePlan(82, 120, { ...parts, value: 'On', toggle: true }).toggle).toBe(false);
  });

  it('gives long names two lines in cards before they are cut', () => {
    expect(headerPlan(130, 220, 'Living room ceiling spotlights', false)).toMatchObject({ stacked: true, lines: 2 });
    expect(headerPlan(130, 220, 'Hall', false)).toMatchObject({ stacked: true, lines: 1 });
    expect(headerPlan(181, 336, 'Bedroom Thermostat', false)).toMatchObject({ stacked: true, lines: 2 });
    expect(headerPlan(378, 336, 'Living room ceiling spotlights', true, true)).toMatchObject({ stacked: false, lines: 2, height: 54 });
    expect(headerPlan(130, 102, 'Living room ceiling spotlights', false)).toMatchObject({ lines: 2, badge: false });
    expect(headerPlan(130, 102, 'Hall', false)).toMatchObject({ lines: 1, badge: true });
  });

  it('splits words over two lines when one line would be small', () => {
    expect(tilePlan(57, 102, { ...parts, value: 'Armed away' }).lines).toBe(2);
    expect(tilePlan(130, 220, { ...parts, value: 'Cotton 40° eco', controls: 2 }).lines).toBe(2);
    expect(tilePlan(276, 220, { ...parts, value: 'Cotton 40° eco', controls: 2 }).lines).toBe(1);
  });

  it('closes a list of 48 dp rows that does not fit with a count of the rest', () => {
    expect(listPlan(220, 2, false)).toEqual({ shown: 2, more: 0 });
    expect(listPlan(220, 7, false)).toEqual({ shown: 2, more: 5 });
    expect(listPlan(336, 9, false)).toEqual({ shown: 5, more: 4 });
  });

  // The same cases run against Sizing.java (`npm run test:java`), so the home screen and the preview agree.
  describe('shared cases', () => {
    const lines = readFileSync(join(import.meta.dirname, 'sizing-cases.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
    const bool = (s: string | undefined) => s === 'true';
    it('has cases of every kind', () => {
      for (const kind of ['class', 'value', 'buttons', 'header', 'tile', 'list']) expect(lines.some((l) => l.startsWith(`${kind}|`))).toBe(true);
    });
    it.each(lines)('%s', (line) => {
      const f = line.split('|');
      const n = (i: number) => Number(f[i]);
      switch (f[0]) {
        case 'class':
          expect(sizeClassOf(n(1), n(2))).toBe(f[3]);
          break;
        case 'value':
          expect(valueSize(f[1]!, f[2]!, n(3), n(4), n(5), n(6))).toBe(n(7));
          break;
        case 'buttons':
          expect(buttonsFit(n(1), n(2))).toBe(n(3));
          break;
        case 'header':
          expect((({ stacked, lines, height }) => ({ stacked, lines, height }))(headerPlan(n(1), n(2), f[3]!, bool(f[4]), bool(f[5])))).toEqual({ stacked: bool(f[6]), lines: n(7), height: n(8) });
          break;
        case 'tile':
          expect(
            tilePlan(n(1), n(2), { title: f[3]!, subtitle: bool(f[4]), value: f[5]!, unit: f[6]!, detail: bool(f[7]), progress: bool(f[8]), controls: n(9), toggle: bool(f[10]) }),
          ).toEqual({ value: n(11), controls: n(12), lines: n(13), toggle: bool(f[14]), inline: bool(f[15]), head: n(16), bar: bool(f[17]), extra: 0 });
          break;
        case 'list':
          expect(listPlan(n(1), n(2), bool(f[3]))).toEqual({ shown: n(4), more: n(5) });
          break;
        case 'extra': {
          const t = tilePlan(n(1), n(2), { title: 'Energy', subtitle: false, value: f[3]!, unit: f[4]!, detail: true, progress: bool(f[5]), extra: n(6), controls: 0, toggle: false });
          expect(`${t.value}|${t.extra}`).toBe(`${f[7]}|${f[8]}`);
          break;
        }
        case 'name': {
          const fit = nameFit(f[1]!, n(2), n(3), n(4), n(5));
          expect(`${fit.size}|${fit.lines}|${fit.fits}`).toBe(`${f[6]}|${f[7]}|${f[8]}`);
          break;
        }
        case 'rowname': {
          const fit = rowName(f[1]!, n(2), bool(f[3]), n(4));
          expect(`${fit.size}|${fit.lines}|${fit.fits}`).toBe(`${f[5]}|${f[6]}|${f[7]}`);
          break;
        }
        case 'small': {
          const s = smallPlan(n(1), n(2), { value: f[3]!, unit: f[4]!, title: f[5]!, button: bool(f[6]) });
          expect(`${s.value}|${s.lines}|${s.name}|${s.badge}`).toBe(`${f[7]}|${f[8]}|${f[9]}|${f[10]}`);
          break;
        }
        case 'smallage': {
          const s = smallPlan(n(1), n(2), { value: f[3]!, unit: f[4]!, title: f[5]!, button: bool(f[6]), age: true });
          expect(`${s.value}|${s.lines}|${s.name}|${s.badge}|${s.age}`).toBe(`${f[7]}|${f[8]}|${f[9]}|${f[10]}|${f[11]}`);
          break;
        }
        case 'side': {
          const h = sideHeader(n(1), n(2), f[3]!, bool(f[4]), bool(f[5]), n(6));
          expect(`${h.stacked}|${h.badge}|${h.lines}|${h.size}|${Math.round(h.height)}`).toBe(f.slice(7, 12).join('|'));
          break;
        }
        case 'listhead':
          expect(listPlan(n(1), n(2), bool(f[3]), n(4))).toEqual({ shown: n(5), more: n(6) });
          break;
        case 'forecasthead': {
          const c = forecastPlan(n(1), n(2), f[3]!, f[4]!, bool(f[5]), n(6), n(7));
          expect(`${c.value}|${c.mode}|${c.count}`).toBe(`${f[8]}|${f[9]}|${f[10]}`);
          break;
        }
        case 'dial':
          expect(`${dialSweep(n(1), n(2), n(3))}|${DIAL_FILL}`).toBe(`${f[4]}|${f[5]}`);
          break;
        case 'gauge':
          expect(gaugeSide(n(1), n(2), f[3]!, bool(f[4]), n(5))).toBe(n(6));
          break;
        case 'forecast': {
          const c = forecastPlan(n(1), n(2), f[3]!, f[4]!, bool(f[5]), n(6));
          expect(`${c.value}|${c.mode}|${c.count}`).toBe(`${f[7]}|${f[8]}|${f[9]}`);
          break;
        }
        case 'people': {
          const g = peopleGrid(n(1), n(2), n(3), bool(f[4]));
          expect(`${g.columns}|${g.lines}|${g.header}|${g.level}`).toBe(f.slice(5).join('|'));
          break;
        }
        case 'spacing': {
          const s = peopleSpacing(peopleGrid(n(1), n(2), n(3), true), n(1), n(3), true);
          expect(`${s.line}|${s.face}`).toBe(`${f[4]}|${f[5]}`);
          break;
        }
        case 'detail': {
          const room = detailRoom(f[1] as PeopleLevel, n(2), n(3), f[4]!, n(5));
          expect(rowDetail(f[6]!, f[7]!, room)).toBe(f[8] ?? '');
          break;
        }
        default:
          throw new Error(`Unknown case ${f[0]}`);
      }
    });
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

  it('lays a tablet’s tall cell out top to bottom: icon, state, name on two lines, switch', () => {
    const plug = state('switch.coffee', 'on', { friendly_name: 'Coffee machine' });
    const html = renderToStaticMarkup(
      createElement(WidgetView, { view: buildView(config('switch', ['switch.coffee']), { states: { 'switch.coffee': plug } }, context), size: { width: 1, height: 1 }, dp: { width: 82, height: 160 }, icon: iconPath }),
    );
    expect(html).toContain('mhw-tall');
    expect(html).toMatch(/mhw-badge[^>]*width:40px/);
    expect(html).toMatch(/mhw-number[^>]*font-size:18px[^>]*>On</);
    expect(html).toMatch(/mhw-title mhw-title-2"[^>]*>Coffee machine<.*role="switch"/);
  });

  it('keeps a 2×1 light’s buttons, on one row with its state, and the bar under them', () => {
    const lamp = state('light.ceiling', 'on', { friendly_name: 'Living room ceiling spotlights', brightness: 128, supported_color_modes: ['brightness'] });
    const html = renderToStaticMarkup(
      createElement(WidgetView, { view: buildView(config('light', ['light.ceiling']), { states: { 'light.ceiling': lamp } }, context), size: { width: 2, height: 1 }, dp: { width: 181, height: 160 }, icon: iconPath }),
    );
    expect(html).toMatch(/mhw-value-line.*mhw-controls is-fixed.*mhw-control.*mhw-control/);
    expect(html).toContain('mhw-progress is-thin');
  });

  it("sets a long name whole in a wide card, wrapping only between words", () => {
    const lamp = state('light.ceiling', 'on', { friendly_name: 'Living room ceiling spotlights', brightness: 128, supported_color_modes: ['brightness'] });
    const html = renderToStaticMarkup(
      createElement(WidgetView, { view: buildView(config('light', ['light.ceiling']), { states: { 'light.ceiling': lamp } }, context), size: { width: 4, height: 2 }, dp: { width: 378, height: 336 }, icon: iconPath }),
    );
    expect(html).toMatch(/mhw-title[^>]*>Living room ceiling spotlights</);
  });

  it('lists a tall weather card’s days one under another, and a low one side by side', () => {
    const sky = state('weather.example', 'sunny', { friendly_name: 'Home', temperature: 21.6, temperature_unit: '°C', humidity: 90 });
    const forecast = { 'weather.example': { forecast: Array.from({ length: 7 }, (_, i) => ({ datetime: new Date(Date.UTC(2026, 3, 15 + i)).toISOString(), condition: 'sunny', temperature: 12 + i, templow: 3 + i })) } };
    const drawAt = (width: number, height: number) =>
      renderToStaticMarkup(
        createElement(WidgetView, { view: buildView(config('weather', ['weather.example']), { states: { 'weather.example': sky }, responses: { forecast } }, context), size: { width: 4, height: 2 }, dp: { width, height }, icon: iconPath }),
      );
    const tall = drawAt(378, 336);
    expect(tall).toContain('mhw-day-rows');
    expect(tall.match(/class="mhw-day-row"/g)).toHaveLength(6);
    const low = drawAt(276, 220);
    expect(low).toContain('mhw-days"');
    expect(low).not.toContain('mhw-day-rows');
  });

  it('draws a thermostat’s dial only where the buttons fit under it', () => {
    const heat = state('climate.hall', 'heat', { friendly_name: 'Hall', temperature: 20, current_temperature: 21, hvac_modes: ['off', 'heat'], min_temp: 7, max_temp: 30, target_temp_step: 0.5 });
    const drawAt = (width: number, height: number) =>
      renderToStaticMarkup(
        createElement(WidgetView, { view: buildView(config('thermostat', ['climate.hall']), { states: { 'climate.hall': heat } }, context), size: { width: 3, height: 2 }, dp: { width, height }, icon: iconPath }),
      );
    expect(drawAt(276, 220)).toContain('mhw-dial');
    const roomy = drawAt(203, 220);
    expect(roomy).toContain('mhw-dial');
    expect(roomy).toContain('mhw-control');
    const bare = drawAt(181, 160);
    expect(bare).toContain('mhw-dial');
    expect(bare).not.toContain('mhw-control');
    const low = drawAt(276, 160);
    expect(low).not.toContain('mhw-dial');
    expect(low).toContain('mhw-control');
  });

  it('drops a one-cell widget’s name rather than clipping it on a short cell', () => {
    const lamp = state('light.desk', 'on', { friendly_name: 'Desk lamp', brightness: 255, supported_color_modes: ['brightness'] });
    const drawAt = (height: number) =>
      renderToStaticMarkup(
        createElement(WidgetView, { view: buildView(config('light', ['light.desk']), { states: { 'light.desk': lamp } }, context), size: { width: 1, height: 1 }, dp: { width: 62, height }, icon: iconPath }),
      );
    expect(drawAt(110)).toContain('Desk lamp');
    expect(drawAt(66)).not.toContain('Desk lamp');
  });

  it('says a device is unavailable in the big text, not a faint footnote', () => {
    const gone = state('input_number.humidity', 'unavailable', { friendly_name: 'Target humidity' });
    const html = draw(config('number', ['input_number.humidity']), [gone], { width: 2, height: 2 });
    expect(html).toMatch(/mhw-number[^>]*>Offline</);
    expect(html).toContain('mhw-offline');
    expect(html).not.toContain('mhw-dim');
  });

  it('counts the rows a list has no room for', () => {
    const lights = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => state(`light.${id}`, 'on', { friendly_name: `Lamp ${id}` }));
    const html = draw(config('light', lights.map((l) => l.entity_id)), lights, { width: 2, height: 2 });
    expect(html).toContain('+4 more');
  });
});
