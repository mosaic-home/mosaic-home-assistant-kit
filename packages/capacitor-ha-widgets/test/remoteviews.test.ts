import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Home-screen widgets are inflated into RemoteViews, which accepts only the classes Android lists in its
// RemoteViews documentation. Any other class (a bare <View> spacer, for instance) makes the launcher show
// "Can't load widget" for the whole widget, which nothing on the JavaScript side can notice.

const android = join(import.meta.dirname, '..', 'android', 'src', 'main');
const minSdk = 26;

/** Classes RemoteViews can inflate on every API level, and the view types they extend. */
const allowed = new Set([
  'FrameLayout',
  'LinearLayout',
  'RelativeLayout',
  'GridLayout',
  'AnalogClock',
  'Button',
  'Chronometer',
  'ImageButton',
  'ImageView',
  'ProgressBar',
  'TextClock',
  'TextView',
  'ViewFlipper',
  'ListView',
  'GridView',
  'StackView',
  'AdapterViewFlipper',
  'ViewStub',
]);

/** Classes RemoteViews gained at the given API level. */
const since: Record<string, number> = { CheckBox: 31, RadioButton: 31, RadioGroup: 31, Switch: 31 };

/** Layout elements that are not views. */
const structural = new Set(['include', 'merge', 'requestFocus']);

const groups = new Set(['FrameLayout', 'LinearLayout', 'RelativeLayout', 'GridLayout', 'ViewFlipper', 'StackView', 'AdapterViewFlipper']);
const textViews = new Set(['TextView', 'Button', 'Chronometer', 'TextClock']);
const imageViews = new Set(['ImageView', 'ImageButton']);

/** Which view classes each RemoteViews setter can act on. */
const setters: Record<string, Set<string>> = {
  setTextViewText: textViews,
  setTextColor: textViews,
  setTextViewTextSize: textViews,
  setImageViewBitmap: imageViews,
  setImageViewResource: imageViews,
  setImageViewIcon: imageViews,
  setImageViewUri: imageViews,
  setProgressBar: new Set(['ProgressBar']),
  setChronometer: new Set(['Chronometer']),
  setChronometerCountDown: new Set(['Chronometer']),
  addView: groups,
  removeAllViews: groups,
};

interface Element {
  file: string;
  line: number;
  name: string;
  id: string | null;
}

function layoutFiles(): string[] {
  const res = join(android, 'res');
  return readdirSync(res)
    .filter((dir) => dir === 'layout' || dir.startsWith('layout-'))
    .flatMap((dir) => readdirSync(join(res, dir)).filter((f) => f.endsWith('.xml')).map((f) => join(res, dir, f)));
}

function elements(file: string): Element[] {
  const text = readFileSync(file, 'utf8');
  const blank = text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
  const found: Element[] = [];
  for (const m of blank.matchAll(/<([A-Za-z][\w.]*)((?:\s[^<>]*)?)\/?>/g)) {
    const id = /android:id="@\+?id\/([\w]+)"/.exec(m[2] ?? '');
    found.push({ file, line: blank.slice(0, m.index).split('\n').length, name: m[1] ?? '', id: id?.[1] ?? null });
  }
  return found;
}

const all = layoutFiles().flatMap(elements);
const rel = (e: Element) => `${e.file.slice(android.length + 1).replaceAll('\\', '/')}:${e.line}`;

describe('RemoteViews layouts', () => {
  it('finds the layouts', () => {
    expect(layoutFiles().length).toBeGreaterThan(50);
    expect(all.length).toBeGreaterThan(150);
  });

  it('use only view classes RemoteViews can inflate', () => {
    const bad = all
      .filter((e) => !structural.has(e.name) && !allowed.has(e.name) && !((since[e.name] ?? Infinity) <= minSdk))
      .map((e) => `${rel(e)} <${e.name}>${since[e.name] ? ` needs API ${since[e.name]}, minSdk is ${minSdk}` : ' is not a RemoteViews class'}`);
    expect(bad).toEqual([]);
  });

  it('set text, images, progress and children only on views that support it', () => {
    const typesById = new Map<string, Set<string>>();
    for (const e of all) if (e.id) typesById.set(e.id, (typesById.get(e.id) ?? new Set()).add(e.name));

    const java = join(android, 'java');
    const sources: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(join(dir, entry.name));
        else if (entry.name.endsWith('.java')) sources.push(join(dir, entry.name));
      }
    };
    walk(java);

    let checked = 0;
    const bad: string[] = [];
    for (const source of sources) {
      const code = readFileSync(source, 'utf8');
      for (const m of code.matchAll(/\.(\w+)\(\s*R\.id\.(\w+)/g)) {
        const accepts = setters[m[1] ?? ''];
        if (!accepts) continue;
        checked++;
        const types = typesById.get(m[2] ?? '');
        const line = code.slice(0, m.index).split('\n').length;
        const where = `${source.slice(java.length + 1).replaceAll('\\', '/')}:${line}`;
        if (!types) bad.push(`${where} ${m[1]}(R.id.${m[2]}) targets an id no layout declares`);
        else for (const t of types) if (!accepts.has(t)) bad.push(`${where} ${m[1]}(R.id.${m[2]}) targets a ${t}`);
      }
    }
    expect(checked).toBeGreaterThan(30);
    expect(bad).toEqual([]);
  });
});
