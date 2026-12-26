import { describe, expect, it } from 'vitest';
import { blocksView, buildView, clockSinceText, errorBlock, inline, needsFor, newConfig, plainText, starterConfig, STARTERS, templateKey, textBlocks, textColor, widgetType, wrapBlocks } from '../src/index.ts';
import type { WidgetConfig, WidgetContext, WidgetData } from '../src/types.ts';

const context: WidgetContext = { now: Date.UTC(2026, 3, 14, 10), locale: 'en-GB', temperatureUnit: '°C' };

describe('markdown for the Template widget', () => {
  it('keeps every new line and reads headings, rules, quotes and nested, numbered lists', () => {
    const blocks = textBlocks('# Home\nLine one\nLine two\n\n---\n> quiet\n- a\n  - b\n3. c', true);
    expect(blocks.map((b) => b.kind)).toEqual(['h', 'p', 'p', 'p', 'hr', 'quote', 'li', 'li', 'li']);
    expect(blocks[0]).toEqual({ kind: 'h', level: 1, runs: [{ text: 'Home' }] });
    expect(blocks[3]).toEqual({ kind: 'p', runs: [] });
    expect(blocks[7]).toMatchObject({ kind: 'li', depth: 1, runs: [{ text: 'b' }] });
    expect(blocks[8]).toMatchObject({ kind: 'li', number: 3, runs: [{ text: 'c' }] });
  });

  it('styles bold, italic, strike, code and links, nested, and leaves lone markers and snake_case alone', () => {
    expect(inline('**21.5 °C** and *rising*')).toEqual([{ text: '21.5 °C', b: true }, { text: ' and ' }, { text: 'rising', i: true }]);
    expect(inline('**bold _and italic_**')).toEqual([{ text: 'bold ', b: true }, { text: 'and italic', b: true, i: true }]);
    expect(inline('~~off~~ `sensor.x` [docs](https://example.org)')).toEqual([
      { text: 'off', s: true },
      { text: ' ' },
      { text: 'sensor.x', code: true },
      { text: ' ' },
      { text: 'docs', link: 'https://example.org' },
    ]);
    expect(inline('2 * 3 = 6, light_kitchen_main, \\*not\\*')).toEqual([{ text: '2 * 3 = 6, light_kitchen_main, *not*' }]);
  });

  it('reads a table with a header row', () => {
    const [table] = textBlocks('| Room | °C |\n|---|---:|\n| Hall | **21** |\n| Loft | 18 |', true);
    expect(table).toMatchObject({ kind: 'table', header: true });
    if (table?.kind !== 'table') throw new Error('not a table');
    expect(table.rows).toHaveLength(3);
    expect(table.rows[1]![1]).toEqual([{ text: '21', b: true }]);
    expect(plainText([table])).toBe('Room  °C\nHall  21\nLoft  18');
  });

  it('with Markdown off, every line is plain', () => {
    expect(textBlocks('# not a heading\n**x**', false)).toEqual([
      { kind: 'p', runs: [{ text: '# not a heading' }] },
      { kind: 'p', runs: [{ text: '**x**' }] },
    ]);
  });
});


const tpl = (options: WidgetConfig['options'] = {}, entities: string[] = []): WidgetConfig => ({ ...newConfig('template', []), entities, options: { ...newConfig('template', []).options, ...options } });
const answered = (blocks: Record<string, unknown>): WidgetData => ({ states: {}, responses: { blocks: { text: JSON.stringify(blocks) } } });

describe('the Template widget', () => {
  it('is in the catalogue at 1x1 to any size, with no entity', () => {
    const type = widgetType('template')!;
    expect(type.entities.count).toBe('none');
    expect(type.minSize).toEqual({ width: 1, height: 1 });
    expect(type.resizable).toBe(true);
  });

  it('wraps every block into one template returning JSON, with the entity and target set first and each block’s lines kept', () => {
    const config = tpl({ variable: 'sensor', title: 'Energy', value: '{{ states(sensor) }}', line1: 'one\ntwo', target: '10' }, ['sensor.energy_today']);
    const wrapped = wrapBlocks(config)!;
    const lines = wrapped.template.split('\n');
    expect(lines[0]).toBe("{% set sensor = 'sensor.energy_today' %}");
    expect(lines[1]).toBe('{% set target = 10 %}');
    expect(wrapped.ranges.map((r) => r.block)).toEqual(['title', 'value', 'line1']);
    const line1 = wrapped.ranges.find((r) => r.block === 'line1')!;
    expect(lines.slice(line1.first - 1, line1.last)).toEqual(['one', 'two']);
    expect(lines.at(-1)).toMatch(/\| tojson \}\}$/);
    expect(errorBlock('TemplateSyntaxError: x, line ' + line1.last, wrapped.ranges)).toBe('line1');
    expect(errorBlock('TemplateSyntaxError: x', wrapped.ranges)).toBeUndefined();
    expect(needsFor(config, context)).toEqual([{ kind: 'template', id: 'blocks', template: wrapped.template }]);
  });

  it('sends stored listeners only while they belong to the template it renders now', () => {
    const config = tpl({ title: 'x', value: '{{ 1 }}' });
    const key = templateKey(wrapBlocks(config)!.template);
    const listeners = { entities: ['sensor.a'], domains: [], all: false, time: false };
    expect(needsFor({ ...config, listeners: { ...listeners, key } }, context)[0]).toMatchObject({ listeners });
    expect(needsFor({ ...config, listeners: { ...listeners, key: 'stale' } }, context)[0]).not.toHaveProperty('listeners');
  });

  it('draws the value, unit, lines and progress; a colour rule names a role or #rrggbb', () => {
    const config = tpl({ title: 't', value: 'v', unit: 'u', line1: 'a', line2: 'b', progress: 'p', target: '8' });
    const view = blocksView(config, { title: 'Energy', value: '4', unit: 'kWh', line1: 'Today', line2: 'Peak 2 kW', progress: '2', colorRule: 'good' }, context);
    expect(view).toMatchObject({ title: 'Energy', value: '4', unit: 'kWh', detail: 'Today', lines: ['Today', 'Peak 2 kW'], progress: 0.25, tone: 'success' });
    expect(blocksView(config, { value: '1', colorRule: '#F80' }, context).color).toBe('#ff8800');
    expect(textColor('rgb(1,2,3)')).toBeUndefined();
  });

  it("shows Home Assistant's error, says when it can't be reached, and asks for a block when empty", () => {
    const config = tpl({ value: '{{ states(' });
    const error = buildView(config, { states: {}, responses: { blocks: { error: "Error rendering template: TemplateSyntaxError: unexpected end of template, expected ')'." } } }, context);
    expect(error.tone).toBe('warning');
    expect(error.message).toBe("TemplateSyntaxError: unexpected end of template, expected ')'.");
    expect(buildView(config, { states: {} }, context).status).toBe('unavailable');
    const empty = buildView(tpl(), { states: {} }, context);
    expect(empty.status).toBe('missing');
    expect(empty.tap).toEqual({ kind: 'open-app' });
  });

  it('keeps its output text for Home Assistant, so an emoji survives the trip', () => {
    const wrapped = wrapBlocks(tpl({ template: '### \u{1F3E0} Home now' }));
    const last = wrapped?.template.split('\n').at(-1) ?? '';
    // Home Assistant parses output that reads as a literal; a lead-in keeps it from doing so.
    expect(last.startsWith('mosaic:{{')).toBe(true);
    // What Home Assistant sends back: tojson escapes the emoji as a surrogate pair.
    const view = buildView(tpl({ template: 'x' }), { states: {}, responses: { blocks: { text: 'mosaic:{"template": "### \\ud83c\\udfe0 Home now"}' } } }, context);
    expect(JSON.stringify(view)).toContain('\u{1F3E0} Home now');
    // An answer from before the lead-in still reads.
    const old = buildView(tpl({ template: 'x' }), { states: {}, responses: { blocks: { text: '{"template": "Home now"}' } } }, context);
    expect(JSON.stringify(old)).toContain('Home now');
  });

  it('names Home Assistant when it fails the request, shows its words and tries again on a tap', () => {
    const config = tpl({ value: '{{ 1 }}' });
    // As a real, degraded server answered a render_template.
    const view = buildView(config, { states: {}, responses: { blocks: { error: 'Invalid JSON in response', failed: true } } }, context);
    expect(view.title).toBe('Home Assistant error');
    expect(view.message).toBe('Invalid JSON in response');
    expect(view.detail).toBe('Invalid JSON in response');
    expect(view.tone).toBe('warning');
    expect(view.tap).toEqual({ kind: 'refresh' });
    // The template's own mistake keeps the widget's name.
    expect(buildView(config, { states: {}, responses: { blocks: { error: 'UndefinedError: x' } } }, context).title).not.toBe('Home Assistant error');
  });

  it('shows what is missing at every size, short and wide included', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { WidgetView } = await import('../src/react/index.ts');
    const { iconPath } = await import('../src/icons.ts');
    const empty = buildView(tpl(), { states: {} }, context);
    for (const dp of [{ width: 181, height: 160 }, { width: 280, height: 160 }, { width: 378, height: 160 }, { width: 181, height: 336 }, { width: 378, height: 336 }]) {
      const html = renderToStaticMarkup(createElement(WidgetView, { view: empty, size: { width: 2, height: 1 }, dp, icon: iconPath }));
      expect(html, `${dp.width}x${dp.height}`).toContain(empty.message);
    }
  });
});

describe('the "Where someone is" starter', () => {
  it('lists everyone when no person is chosen, or the chosen people, sorted by name, in the home’s length unit', () => {
    const all = starterConfig('person', [], { lengthUnit: 'km' });
    expect(all.entities).toEqual([]);
    const template = wrapBlocks(all)!.template;
    expect(template).toContain('{% set people = [] %}');
    expect(template).toContain('states.person');
    expect(template).toContain("sort(attribute='name')");
    expect(template).toContain('distance(p.entity_id)');
    expect(template).toContain('state_translated(p.entity_id)');
    expect(template).toContain(' km');
    const chosen = starterConfig('person', ['person.alex', 'sensor.x', 'person.sam'], { lengthUnit: 'mi' });
    expect(chosen.entities).toEqual(['person.alex', 'person.sam']);
    expect(wrapBlocks(chosen)!.template).toContain("{% set people = ['person.alex', 'person.sam'] %}");
    expect(wrapBlocks(chosen)!.template).toContain(' mi');
    expect(STARTERS.find((s) => s.id === 'person')!.entity!.many).toBe(true);
  });

  it('turns the rows into faces with a chip coloured by state, the distance when away, and since when as a clock time', () => {
    const now = new Date(2026, 3, 14, 20, 0).getTime();
    const config = starterConfig('person');
    const rows = [
      { id: 'person.alex', title: 'Alex Morgan', picture: '/api/image/alex.png', chip: 'Home', tone: 'good', detail: '', since: new Date(2026, 3, 14, 18, 42).toISOString() },
      { id: 'person.sam', title: 'Sam Rivers', picture: '', chip: 'Away', tone: 'off', detail: '3.9 km', since: new Date(2026, 3, 12, 7, 5).toISOString() },
      { id: 'person.kai', title: 'Kai Stone', chip: 'Unknown', tone: 'muted', since: new Date(2026, 2, 30, 9, 0).toISOString() },
      { title: '' },
    ];
    const view = buildView(config, answered({ title: 'People', value: '1', unit: 'home', rows }), { ...context, now });
    expect(view.layout).toBe('list');
    expect(view.subtitle).toBe('1 home');
    expect(config.options.icon).toBe('mdi:account-group');
    expect(view.rows).toEqual([
      { id: 'person.alex', title: 'Alex Morgan', initials: 'AM', tone: 'success', picture: { kind: 'url', url: '/api/image/alex.png' }, chip: 'Home', since: 'since 18:42', brief: 'Home' },
      { id: 'person.sam', title: 'Sam Rivers', initials: 'SR', tone: 'off', chip: 'Away', detail: '3.9 km', since: 'since Sun 7:05', brief: 'Away' },
      { id: 'person.kai', title: 'Kai Stone', initials: 'KS', tone: 'unavailable', chip: 'Unknown', since: 'since 30 Mar', brief: 'Unknown' },
    ]);
    const broken = buildView(config, { states: {}, responses: { blocks: { text: '{"rows": "nope"}' } } }, context);
    expect(broken.tone).toBe('warning');
  });

  it('never says "ago": today a time, this week a weekday and time, before that a date', () => {
    const now = new Date(2026, 3, 14, 20, 0).getTime();
    expect(clockSinceText(new Date(2026, 3, 14, 18, 42).getTime(), now, 'en-GB')).toBe('since 18:42');
    expect(clockSinceText(new Date(2026, 3, 13, 23, 10).getTime(), now, 'en-GB')).toBe('since Mon 23:10');
    expect(clockSinceText(new Date(2026, 3, 1, 8, 0).getTime(), now, 'en-GB')).toBe('since 1 Apr');
  });
});

describe('starters that read one entity', () => {
  it('ask for it before rendering anything, then render with it bound', () => {
    const none = starterConfig('energy');
    expect(needsFor(none, context)).toEqual([]);
    expect(buildView(none, { states: {} }, context)).toMatchObject({ status: 'missing', message: 'Choose: energy sensor' });
    const chosen = starterConfig('energy', ['sensor.energy_today', 'sensor.other']);
    expect(chosen.entities).toEqual(['sensor.energy_today']);
    expect(wrapBlocks(chosen)!.template.split('\n')[0]).toBe("{% set sensor = 'sensor.energy_today' %}");
  });
});
