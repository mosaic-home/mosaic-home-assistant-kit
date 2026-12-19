import { describe, expect, it } from 'vitest';
import { buildView, inline, needsFor, newConfig, plainText, textBlocks, textColor, widgetType } from '../src/index.ts';
import type { WidgetConfig, WidgetContext, WidgetData } from '../src/types.ts';

const context: WidgetContext = { now: Date.UTC(2026, 3, 14, 10), locale: 'en-GB', temperatureUnit: '°C' };
const tpl = (options: WidgetConfig['options'] = {}, name?: string): WidgetConfig => ({ ...newConfig('template', []), ...(name ? { name } : {}), options: { ...newConfig('template', []).options, ...options } });
const answered = (text: string, color?: string): WidgetData => ({ states: {}, responses: { text: { text }, ...(color !== undefined ? { color: { text: color } } : {}) } });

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

describe('the Template widget', () => {
  it('is in the catalogue at 1x1 to any size, with no entity', () => {
    const type = widgetType('template')!;
    expect(type.entities.count).toBe('none');
    expect(type.minSize).toEqual({ width: 1, height: 1 });
    expect(type.resizable).toBe(true);
  });

  it('asks Home Assistant to render the template unchanged, and the colour rule when there is one', () => {
    const template = "{% for s in states.sensor %}{{ s.name }}\n{% endfor %}";
    expect(needsFor(tpl({ template }), context)).toEqual([{ kind: 'template', id: 'text', template }]);
    expect(needsFor(tpl({ template, colorRule: "{{ 'danger' }}" }), context)).toEqual([
      { kind: 'template', id: 'text', template },
      { kind: 'template', id: 'color', template: "{{ 'danger' }}" },
    ]);
    expect(needsFor(tpl({ template: '   ' }), context)).toEqual([]);
  });

  it('draws the rendered text with its alignment, size and colour; no header unless named', () => {
    const view = buildView(tpl({ template: 'x', align: 'center', valign: 'middle', size: 'l', color: 'success' }), answered('## 21 °C\nHall'), context);
    expect(view.layout).toBe('text');
    expect(view.status).toBe('ok');
    expect(view.title).toBe('');
    expect(view.text).toEqual({ blocks: [{ kind: 'h', level: 2, runs: [{ text: '21 °C' }] }, { kind: 'p', runs: [{ text: 'Hall' }] }], align: 'center', valign: 'middle', size: 'l', color: 'success' });
    expect(buildView(tpl({ template: 'x' }, 'Weather'), answered('ok'), context).title).toBe('Weather');
  });

  it('a colour rule wins over the chosen colour; a custom colour is used as #rrggbb; nonsense falls back', () => {
    expect(buildView(tpl({ template: 'x', color: 'accent', colorRule: 'r' }), answered('t', ' Danger '), context).text?.color).toBe('danger');
    expect(buildView(tpl({ template: 'x', colorRule: 'r' }), answered('t', '#f80'), context).text?.color).toBe('#ff8800');
    expect(buildView(tpl({ template: 'x', color: 'accent', colorRule: 'r' }), answered('t', 'purple-ish'), context).text?.color).toBe('accent');
    expect(buildView(tpl({ template: 'x', color: 'custom', customColor: '#123ABC' }), answered('t'), context).text?.color).toBe('#123abc');
    expect(buildView(tpl({ template: 'x' }), answered('t'), context).text?.color).toBeUndefined();
    expect(textColor('rgb(1,2,3)')).toBeUndefined();
  });

  it("shows Home Assistant's template error, says when it can't be reached, and asks for a template when empty", () => {
    const error = buildView(tpl({ template: '{{ states(' }), { states: {}, responses: { text: { error: "TemplateSyntaxError: unexpected end of template, expected ')'." } } }, context);
    expect(error.tone).toBe('warning');
    expect(error.message).toContain('TemplateSyntaxError');
    expect(error.text?.color).toBe('warning');
    expect(buildView(tpl({ template: 'x' }), { states: {} }, context).status).toBe('unavailable');
    const empty = buildView(tpl(), { states: {} }, context);
    expect(empty.status).toBe('missing');
    expect(empty.message).toBe('Write a template');
    expect(empty.tap).toEqual({ kind: 'open-app' });
  });
});
