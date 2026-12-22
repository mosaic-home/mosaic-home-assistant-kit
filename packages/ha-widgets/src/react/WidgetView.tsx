import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { durationText } from '../format.ts';
import { BUTTON, DIAL_FILL, GAP, GAUGE_MIN, HEADER, ROW, TALL, TOGGLE, besideLines, besideRoom, cellDp, dialSweep, forecastPlan, gaugeSide, headerPlan, headName, listPlan, nameFit, paddingOf, rowName, sideHeader, sizeClassOf, smallPlan, tilePlan, valueSize, type NameFit, type SizeClass } from '../sizing.ts';
import type { CellSize } from '../types.ts';
import type { Action, Control, Gauge, Picture, RichText, Row, Run, Series, TextBlock, View } from '../view.ts';
import { Face, FacePile, PeopleList, PersonCard } from './Person.tsx';
import { smallText } from './personLayout.ts';

export interface WidgetViewProps {
  view: View;
  /** Home-screen cells it stands for. */
  size: CellSize;
  /**
   * Its size in dp, as a launcher reports it to the home-screen widget; by default the cells' size on Android's
   * reference grid. The card is drawn at exactly this size (1 dp = 1 px), so it shows what a phone shows.
   */
  dp?: { width: number; height: number };
  /** SVG path for an icon name (`iconPath` from `@mosaic-home/ha-widgets/icons`, or the app's own). */
  icon: (name: string) => string;
  /** A URL the browser can load for a picture (a camera proxy with a token), or null to leave it out. */
  picture?: (picture: Picture) => string | null;
  /** Taps; leave out for a preview that does nothing. */
  onAction?: (action: Action) => void;
  className?: string;
}

/** The size class for cells on Android's reference grid. */
export function sizeClass(size: CellSize): SizeClass {
  const dp = cellDp(size);
  return sizeClassOf(dp.width, dp.height);
}

function Svg({ path, size = 20 }: { path: string; size?: number }) {
  return (
    <svg className="mhw-icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={path} fill="currentColor" />
    </svg>
  );
}

/** Seconds left until `to`, ticking once a second. */
function useCountdown(to: number | undefined): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!to) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [to]);
  return to ? durationText(Math.max(0, (to - now) / 1000)) : null;
}

function Chart({ series }: { series: Series }) {
  const fade = useId();
  const { points, min, max } = series;
  const span = max - min || 1;
  const step = 100 / Math.max(1, points.length - 1);
  const coords = points.map((p, i) => `${(i * step).toFixed(2)},${(36 - ((p - min) / span) * 32 - 2).toFixed(2)}`);
  return (
    <svg className="mhw-chart" viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mhw-chart-fade-top" />
          <stop offset="1" className="mhw-chart-fade-bottom" />
        </linearGradient>
      </defs>
      <polygon points={`0,36 ${coords.join(' ')} 100,36`} fill={`url(#${fade})`} />
      <polyline points={coords.join(' ')} className="mhw-chart-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** A 270° dial: the track, the arc to the value, a knob, and a mark for the second value. */
function Dial({ gauge }: { gauge: Gauge }) {
  const sweep = dialSweep(gauge.value, gauge.min, gauge.max);
  const r = 42;
  const length = 2 * Math.PI * r * 0.75;
  const point = (degrees: number) => {
    const angle = ((135 + degrees) * Math.PI) / 180;
    return { x: 50 + Math.cos(angle) * r, y: 50 + Math.sin(angle) * r };
  };
  const knob = point(sweep);
  const marker = gauge.marker !== undefined ? point(dialSweep(gauge.marker, gauge.min, gauge.max)) : null;
  return (
    <svg className="mhw-dial" viewBox="0 0 100 100" aria-hidden="true">
      <circle className="mhw-dial-track" cx="50" cy="50" r={r} strokeDasharray={`${length} 999`} transform="rotate(135 50 50)" />
      <circle className="mhw-dial-value" cx="50" cy="50" r={r} strokeDasharray={`${(length * sweep) / 270} 999`} strokeOpacity={DIAL_FILL} transform="rotate(135 50 50)" />
      {marker ? <circle className="mhw-dial-marker" cx={marker.x} cy={marker.y} r="1.8" /> : null}
      <circle className="mhw-dial-knob-ring" cx={knob.x} cy={knob.y} r="5" />
      <circle className="mhw-dial-knob" cx={knob.x} cy={knob.y} r="3.4" />
    </svg>
  );
}

/** Text sizes in px: the fixed steps, and the ladder `auto` walks down until the text fits (shared with Renderer.java). */
export const TEXT_SIZES = { s: 12, m: 15, l: 20, xl: 28 } as const;
export const FIT_LADDER = [40, 32, 28, 24, 20, 17, 15, 13, 12, 11, 10] as const;

/** A colour from `RichText.color`: a tone's variable, or the hex itself. */
function textColorCss(color: string | undefined): string | undefined {
  if (!color) return undefined;
  return color.startsWith('#') ? color : `var(--mhw-text-${color})`;
}

function Runs({ runs, onLink }: { runs: Run[]; onLink: ((url: string) => void) | undefined }) {
  return (
    <>
      {runs.map((r, i) => {
        let node: ReactNode = r.text;
        if (r.code) node = <code>{node}</code>;
        if (r.b) node = <strong>{node}</strong>;
        if (r.i) node = <em>{node}</em>;
        if (r.s) node = <s>{node}</s>;
        if (r.link) {
          const url = r.link;
          node = onLink ? (
            <a
              href={url}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onLink(url);
              }}
            >
              {node}
            </a>
          ) : (
            <u>{node}</u>
          );
        }
        return <span key={i}>{node}</span>;
      })}
    </>
  );
}

function Block({ block, onLink }: { block: TextBlock; onLink: ((url: string) => void) | undefined }) {
  switch (block.kind) {
    case 'hr':
      return <hr className="mhw-rt-hr" />;
    case 'h':
      return (
        <div className={`mhw-rt-h mhw-rt-h${block.level}`}>
          <Runs runs={block.runs} onLink={onLink} />
        </div>
      );
    case 'li':
      return (
        <div className="mhw-rt-li" style={{ paddingInlineStart: `${1.2 + block.depth}em` }}>
          <span className="mhw-rt-mark">{block.number !== undefined ? `${block.number}.` : '•'}</span>
          <Runs runs={block.runs} onLink={onLink} />
        </div>
      );
    case 'quote':
      return (
        <div className="mhw-rt-quote">
          <Runs runs={block.runs} onLink={onLink} />
        </div>
      );
    case 'table':
      return (
        <table className="mhw-rt-table">
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) =>
                  r === 0 && block.header ? (
                    <th key={c}>
                      <Runs runs={cell} onLink={onLink} />
                    </th>
                  ) : (
                    <td key={c}>
                      <Runs runs={cell} onLink={onLink} />
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      );
    default:
      return (
        <div className="mhw-rt-p">
          {block.runs.length ? <Runs runs={block.runs} onLink={onLink} /> : ' '}
        </div>
      );
  }
}

/** The Template widget's text: aligned, coloured, and at `auto` as large as still fits the widget. */
export function RichTextView({ text, onLink }: { text: RichText; onLink?: ((url: string) => void) | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  const fixed = text.size === 'auto' ? null : TEXT_SIZES[text.size];
  const [fit, setFit] = useState<number>(fixed ?? FIT_LADDER[0]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (fixed !== null) {
      setFit(fixed);
      return;
    }
    const measure = (): void => {
      // Words stay whole while a size is tried; only at the smallest may a long word break.
      el.style.overflowWrap = 'normal';
      for (const px of FIT_LADDER) {
        el.style.fontSize = `${px}px`;
        if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) {
          setFit(px);
          return;
        }
      }
      el.style.overflowWrap = 'anywhere';
      setFit(10);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [text, fixed]);
  const style = { fontSize: `${fit}px`, textAlign: text.align, justifyContent: text.valign === 'middle' ? 'center' : text.valign === 'bottom' ? 'flex-end' : 'flex-start', color: textColorCss(text.color) } as CSSProperties;
  return (
    <div ref={box} className="mhw-richtext" style={style}>
      <div className="mhw-rt-inner">
        {text.blocks.map((block, i) => (
          <Block key={i} block={block} onLink={onLink} />
        ))}
      </div>
    </div>
  );
}
/** A widget's view as a card, at its size in dp and laid out for it. */
export function WidgetView({ view, size, dp, icon, picture, onAction, className }: WidgetViewProps) {
  const box = dp ?? cellDp(size);
  const W = box.width;
  const H = box.height;
  const cls = sizeClassOf(W, H);
  const pad = paddingOf(cls);
  const innerW = W - 2 * pad;
  const innerH = H - 2 * pad;
  const countdown = useCountdown(view.countdown);
  const value = countdown ?? view.value;
  const tap = (action: Action | undefined) => (action && onAction ? () => onAction(action) : undefined);
  const pictureUrl = view.picture && picture ? picture(view.picture) : null;
  const style = { width: `${W}px`, height: `${H}px`, '--mhw-pad': `${pad}px`, ...(view.color ? { '--mhw-tone': view.color } : {}) } as CSSProperties;
  const people = view.layout === 'list' && view.rows?.some((row) => row.initials) ? view.rows : null;
  const on = view.status === 'ok' && Boolean(view.toggle?.on);
  const classes = [
    'mhw',
    `mhw-${cls}`,
    `mhw-layout-${view.layout}`,
    `mhw-tone-${view.tone}`,
    view.status === 'unavailable' ? 'mhw-offline' : view.status !== 'ok' ? 'mhw-dim' : '',
    view.avatar || people ? 'mhw-has-faces' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const reading = value ? `${value}${view.unit ? ` ${view.unit}` : ''}` : undefined;
  const message = view.message && (!view.rows?.length || view.status !== 'ok') ? view.message : undefined;
  const detailLine = view.detail ?? (view.layout === 'list' ? undefined : message);

  const badge = (px: number, solid = on || view.layout === 'button') => (
    <span className={`mhw-badge${solid && view.status === 'ok' ? ' is-solid' : ''}`} style={{ width: px, height: px }}>
      <Svg path={icon(view.icon)} size={Math.round(px * 0.54)} />
    </span>
  );
  const lead = (px: number) =>
    view.avatar ? <Face initials={view.avatar.initials} picture={view.avatar.picture} load={picture} size={px} badge={view.avatar.badge ? icon(view.avatar.badge) : undefined} /> : badge(px);
  const toggle = view.toggle ? (
    <button
      type="button"
      role="switch"
      aria-checked={view.toggle.on}
      aria-label={view.title}
      className={`mhw-switch${view.toggle.on ? ' is-on' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onAction?.(view.toggle!.action);
      }}
    />
  ) : null;
  /** The name's props: the lines and size it was set with (`nameFit`: wrapped between words, never inside one). */
  const named = (fit: NameFit | undefined, lines: number) => ({
    className: `mhw-title${(fit ? fit.lines : lines) > 1 ? ' mhw-title-2' : ''}`,
    ...(fit ? { style: { fontSize: `${fit.size}px` } } : {}),
  });
  const titles = (line?: string, more?: string, lines = 1, fit?: NameFit) => (
    <span className="mhw-titles">
      {view.title ? <span {...named(fit, lines)}>{view.title}</span> : null}
      {line ? <span className="mhw-subtitle">{line}</span> : null}
      {more ? <span className="mhw-detail">{more}</span> : null}
    </span>
  );
  /** The header beside the badge, with the switch at its end when asked. */
  const header = (line: string | undefined, withToggle: boolean, px = HEADER) => {
    const switched = withToggle && Boolean(view.toggle);
    const beside = nameFit(view.title, besideRoom(W, H, switched, px), besideLines(W, H, view.title, switched), 14, 12);
    // A name that does not fit beside the badge keeps the badge's room instead (the badge is dropped).
    const alone = beside.fits ? beside : nameFit(view.title, innerW - (switched ? TOGGLE + 8 : 0), px >= 38 ? 2 : 1, 14, 12);
    return (
      <div className="mhw-head">
        {beside.fits ? lead(px) : null}
        {titles(line, undefined, alone.lines, alone)}
        {withToggle ? toggle : null}
      </div>
    );
  };

  /** The header of a card with a body of its own: beside the badge while the name fits there at 12 dp, else stacked under it. */
  const cardHeader = (line: string | undefined, withToggle: boolean, minBody: number) => {
    const side = sideHeader(W, H, view.title, Boolean(line), withToggle && Boolean(view.toggle), minBody);
    const fit: NameFit = { size: side.size, lines: side.lines, fits: true };
    if (!side.stacked) {
      return (
        <div className="mhw-head">
          {side.badge ? lead(HEADER) : null}
          {titles(line, undefined, side.lines, fit)}
          {withToggle ? toggle : null}
        </div>
      );
    }
    return (
      <div className="mhw-head mhw-head-stacked">
        <div className="mhw-head-top">
          {lead(HEADER)}
          {withToggle ? toggle : null}
        </div>
        {titles(line, undefined, side.lines, fit)}
      </div>
    );
  };

  const controls = (list: Control[], fixed = false) =>
    list.length ? (
      <div className={`mhw-controls${fixed ? ' is-fixed' : ''}`}>
        {list.map((control) => (
          <button
            key={control.id}
            type="button"
            className={`mhw-control${control.active ? ' is-active' : ''}`}
            aria-label={control.label}
            title={control.label}
            onClick={(e) => {
              e.stopPropagation();
              onAction?.(control.action);
            }}
          >
            <Svg path={icon(control.icon)} size={24} />
          </button>
        ))}
      </div>
    ) : null;

  const big = (px: number, text = value) =>
    text ? (
      <div className="mhw-value">
        <span className="mhw-number" style={{ fontSize: `${px}px` }}>
          {text}
        </span>
        {view.unit ? <span className="mhw-unit">{view.unit}</span> : null}
      </div>
    ) : null;
  const bar = (thin: boolean) =>
    view.progress !== undefined ? (
      <div className={`mhw-progress${thin ? ' is-thin' : ''}`} aria-hidden="true">
        <span style={{ width: `${Math.round(Math.min(1, Math.max(0, view.progress)) * 100)}%` }} />
      </div>
    ) : null;
  const progress = bar(false);
  // Unavailable or missing without a value: the reason is the big text (faint).
  const bigText = value ?? (view.status !== 'ok' && (view.layout === 'tile' || view.layout === 'control' || view.layout === 'value') ? message : undefined);
  const plan = tilePlan(W, H, {
    title: view.title,
    subtitle: Boolean(view.subtitle),
    value: bigText ?? '',
    unit: view.unit ?? '',
    detail: Boolean(detailLine),
    extra: Math.max(0, (view.lines?.length ?? 0) - 1),
    progress: view.progress !== undefined,
    controls: view.controls.length,
    toggle: Boolean(view.toggle),
  });

  let body: ReactNode;
  if (view.layout === 'text') {
    body = (
      <>
        {view.title && cls !== 'small' && cls !== 'wide' ? header(undefined, false, cls === 'short' ? 30 : 38) : null}
        {view.text ? <RichTextView text={view.text} onLink={onAction ? (url: string) => void window.open(url, '_blank', 'noopener') : undefined} /> : <div className="mhw-message">{view.message}</div>}
      </>
    );
  } else if ((cls === 'small' || (cls === 'tall' && view.layout !== 'picture')) && (view.avatar || people)) {
    // One cell: the face says who, so the place gets the line the name would take.
    body = (
      <>
        {view.avatar ? (
          <Face initials={view.avatar.initials} picture={view.avatar.picture} load={picture} size={cls === 'tall' ? Math.min(56, W - 20) : 36} badge={view.avatar.badge ? icon(view.avatar.badge) : undefined} />
        ) : (
          <FacePile rows={people!} load={picture} face={26} max={Math.max(1, Math.floor((innerW - 26) / 19) + 1)} />
        )}
        {value ? (
          <div className="mhw-value">
            <span className="mhw-number" style={{ fontSize: smallText(reading ?? '') }}>
              {value}
            </span>
            {view.unit ? <span className="mhw-unit">{view.unit}</span> : null}
          </div>
        ) : null}
      </>
    );
  } else if (cls === 'small') {
    // One cell: the icon (solid while on), the state as large as fits, and the name on up to two lines.
    // A short cell (as low as 60 dp) drops the name's second line, then shrinks the icon, then drops the name.
    const one = smallPlan(W, H, { value: bigText ?? '', unit: view.unit ?? '', title: view.title, button: view.layout === 'button' });
    const name = one.name ? nameFit(view.title, innerW, one.name, 10, 9) : undefined;
    body = (
      <>
        {badge(one.badge)}
        {view.layout === 'button' ? null : one.lines > 1 ? (
          <div className="mhw-value">
            <span className="mhw-number mhw-number-2" style={{ fontSize: `${one.value}px` }}>
              {value}
            </span>
          </div>
        ) : (
          big(one.value)
        )}
        {view.title && name ? <span {...named(name, name.lines)}>{view.title}</span> : null}
      </>
    );
  } else if (cls === 'tall' && view.layout !== 'picture') {
    // One narrow column taller than wide: the icon on top; the state, the name on two lines and the switch at the foot.
    body = (
      <>
        {badge(view.layout === 'button' ? 48 : TALL.icon)}
        <div className="mhw-spacer" />
        {view.layout === 'button' || !value ? null : (
          <div className="mhw-value">
            <span className={`mhw-number${plan.lines > 1 ? ' mhw-number-2' : ''}`} style={{ fontSize: `${plan.value}px` }}>
              {reading}
            </span>
          </div>
        )}
        {view.title ? <span {...named(nameFit(view.title, innerW, 2, 13, 12), 2)}>{view.title}</span> : null}
        {plan.toggle ? toggle : null}
      </>
    );
  } else if (cls === 'wide' && view.layout !== 'media' && view.layout !== 'picture' && !people?.some((row) => row.chip)) {
    // One line: the value under the name, the buttons and the switch at the end.
    const line = view.layout === 'button' ? view.subtitle : view.layout === 'list' ? (reading ?? view.message) : (reading ?? view.detail ?? view.subtitle);
    const leadPx = Math.max(24, Math.min(38, H - 16));
    const shownControls = view.layout === 'list' ? 0 : plan.controls;
    const endToggle = !(view.layout === 'list' && !people) && Boolean(view.toggle);
    const room = innerW - leadPx - 10 - shownControls * (BUTTON + GAP) - (endToggle ? TOGGLE + GAP : 0);
    const twoLines = line ? innerH >= 2 * 17 + 16 + 4 : innerH >= 2 * 17 + 4;
    const beside = rowName(view.title, room, twoLines);
    // A name that does not fit beside the badge keeps the badge's room (a face stays).
    const bare = !beside.fits && !view.avatar;
    const name = bare ? rowName(view.title, room + leadPx + 10, twoLines) : beside;
    body = (
      <>
        <div className="mhw-head">
          {bare ? null : lead(leadPx)}
          {titles(line, view.avatar && value && W >= 200 ? view.detail : undefined, 1, name)}
        </div>
        {people && W >= 200 ? <FacePile rows={people} load={picture} face={32} max={W >= 280 ? 5 : 3} /> : null}
        {view.layout === 'list' ? null : controls(view.controls.slice(0, plan.controls), true)}
        {view.layout === 'list' && !people ? null : toggle}
      </>
    );
  } else if (people) {
    body = <PeopleList rows={people} load={picture} header={header(view.subtitle ?? reading, false)} widthDp={W} heightDp={H} />;
  } else if (view.avatar) {
    body = <PersonCard view={view} load={picture} icon={icon} widthDp={W} heightDp={H} />;
  } else if (view.layout === 'picture') {
    body = (
      <>
        {pictureUrl ? <img className="mhw-picture" src={pictureUrl} alt="" /> : <div className="mhw-picture mhw-picture-empty"><Svg path={icon(view.status === 'ok' ? 'image-off-outline' : view.icon)} size={30} /></div>}
        <div className="mhw-overlay">
          {view.title ? <span className="mhw-title">{view.title}</span> : null}
          {view.detail || message ? <span className="mhw-detail">{view.status === 'ok' ? view.detail : message}</span> : null}
        </div>
      </>
    );
  } else if (view.layout === 'media') {
    body = media();
  } else if (cls === 'short') {
    body = rowBody();
  } else if (view.layout === 'button') {
    // A big button: the icon on its solid tile, the name under it.
    const px = Math.round(Math.max(44, Math.min(76, innerH * 0.42, innerW * 0.5)));
    body = (
      <div className="mhw-button-face">
        {badge(px)}
        <span {...named(nameFit(view.title, innerW, 2, 16, 12), 2)}>{view.title}</span>
        {view.subtitle || message ? <span className="mhw-subtitle">{view.status === 'ok' ? view.subtitle : message}</span> : null}
      </div>
    );
  } else if (view.layout === 'list') {
    const rows = view.rows ?? [];
    const hasControls = view.controls.length > 0;
    const fit = listPlan(H, rows.length, hasControls, sideHeader(W, H, view.title, Boolean(reading ?? view.subtitle), innerW >= 150 && Boolean(view.toggle), ROW).height);
    body = (
      <>
        {cardHeader(reading ?? view.subtitle, innerW >= 150, ROW)}
        {rows.length ? (
          <RowList rows={rows.slice(0, fit.shown)} more={fit.more} icons={innerW >= 150} icon={icon} picture={picture} onAction={onAction} />
        ) : (
          <div className="mhw-empty">
            <Svg path={icon(view.icon)} size={Math.min(40, Math.max(24, innerH / 5))} />
            <span>{view.message ?? view.value}</span>
          </div>
        )}
        {controls(view.controls.slice(0, plan.controls))}
      </>
    );
  } else if (view.layout === 'forecast') {
    const coming = forecastPlan(W, H, value ?? '', view.unit ?? '', Boolean(view.detail), view.days?.length ?? 0, sideHeader(W, H, view.title, Boolean(view.subtitle), false, 80).height);
    body = (
      <>
        {cardHeader(view.subtitle, false, 80)}
        {big(coming.value)}
        {view.detail ? <div className="mhw-detail">{view.detail}</div> : null}
        {view.days?.length && coming.mode === 'rows' ? (
          // A tall card: the days one under another, each with its icon, its chance of rain and its low and high.
          <div className="mhw-day-rows">
            {view.days.slice(0, coming.count).map((day, i) => (
              <div key={i} className="mhw-day-row">
                <span className="mhw-day-label">{day.label}</span>
                <Svg path={icon(day.icon)} size={22} />
                <span className="mhw-day-rain">{day.precipitation ?? ''}</span>
                <span className="mhw-day-low">{day.low}</span>
                <span className="mhw-day-high">{day.high}</span>
              </div>
            ))}
          </div>
        ) : view.days?.length ? (
          <div className="mhw-days">
            {view.days.slice(0, coming.count).map((day, i) => (
              <div key={i} className="mhw-day">
                <span className="mhw-day-label">{day.label}</span>
                <Svg path={icon(day.icon)} size={22} />
                <span className="mhw-day-high">{day.high}</span>
                {day.low ? <span className="mhw-day-low">{day.low}</span> : null}
              </div>
            ))}
          </div>
        ) : null}
        {message && view.status !== 'ok' ? <div className="mhw-message">{message}</div> : null}
      </>
    );
  } else if (view.layout === 'chart') {
    body = (
      <>
        {cardHeader(undefined, false, 70)}
        {big(valueSize(value ?? '', view.unit ?? '', innerW, 44, cls === 'large' ? 44 : 36))}
        {view.series ? <Chart series={view.series} /> : <div className="mhw-spacer" />}
        {detailLine ? <div className="mhw-detail">{detailLine}</div> : null}
      </>
    );
  } else if (view.layout === 'answer') {
    const lines = Math.max(2, Math.floor((innerH - sideHeader(W, H, view.title, false, false, 60).height - 6 - (view.detail ? 18 : 0)) / 19));
    body = (
      <>
        {cardHeader(undefined, false, 60)}
        {view.value ? (
          <div className="mhw-answer" style={{ WebkitLineClamp: lines }}>
            {view.value}
          </div>
        ) : (
          <div className="mhw-empty">
            <Svg path={icon(view.icon)} size={30} />
            <span>{view.message ?? 'Tap to ask'}</span>
          </div>
        )}
        {view.detail ? <div className="mhw-detail">{view.detail}</div> : null}
      </>
    );
  } else if (view.gauge && !view.countdown && view.status === 'ok' && gaugeSide(W, H, view.title, Boolean(view.subtitle), plan.controls) > 0) {
    // A dial only where it has room beside the buttons; a card too low for both is a plain tile (the next branch).
    const shown = view.controls.slice(0, plan.controls);
    const side = gaugeSide(W, H, view.title, Boolean(view.subtitle), plan.controls);
    body = (
      <>
        {cardHeader(view.subtitle, false, GAUGE_MIN + (plan.controls > 0 ? BUTTON + GAP + 4 : 0))}
        <div className="mhw-gauge">
          <Dial gauge={view.gauge} />
          <div className="mhw-gauge-text">
            <span className="mhw-number" style={{ fontSize: `${valueSize(`${value ?? ''}`, view.unit ?? '', side * 0.66, side * 0.3, 40, 16)}px` }}>
              {value}
              {view.unit ? <span className="mhw-unit"> {view.unit}</span> : null}
            </span>
            {view.detail ? <span className="mhw-detail">{view.detail}</span> : null}
          </div>
        </div>
        {controls(shown)}
      </>
    );
  } else {
    const head = headerPlan(W, H, view.title, Boolean(view.subtitle), Boolean(view.toggle));
    const headFit = headName(W, H, view.title, Boolean(view.toggle), { ...head, lines: plan.head });
    body = (
      <>
        {head.stacked ? (
          <div className="mhw-head mhw-head-stacked">
            <div className="mhw-head-top">
              {lead(HEADER)}
              {toggle}
            </div>
            {titles(view.subtitle, undefined, plan.head, headFit)}
          </div>
        ) : (
          <div className="mhw-head">
            {head.badge ? lead(HEADER) : null}
            {titles(view.subtitle, undefined, plan.head, headFit)}
            {toggle}
          </div>
        )}
        {plan.inline ? (
          // Too low for buttons under the state: the state with the buttons at its end, the thin bar under them.
          <>
            {detailLine && detailLine !== bigText ? <div className="mhw-detail">{detailLine}</div> : null}
            <div className="mhw-value-line">
              {plan.lines > 1 ? (
                <div className="mhw-value">
                  <span className="mhw-number mhw-number-2" style={{ fontSize: `${plan.value}px` }}>
                    {bigText}
                  </span>
                </div>
              ) : (
                big(plan.value, bigText)
              )}
              {controls(view.controls.slice(0, plan.controls), true)}
            </div>
            {bar(true)}
          </>
        ) : plan.lines > 1 ? (
          <div className="mhw-value">
            <span className="mhw-number mhw-number-2" style={{ fontSize: `${plan.value}px` }}>
              {bigText}
            </span>
          </div>
        ) : (
          big(plan.value, bigText)
        )}
        {plan.inline ? null : (
          <>
            {detailLine && detailLine !== bigText ? <div className="mhw-detail">{detailLine}</div> : null}
            {(view.lines ?? []).slice(1, 1 + plan.extra).map((line, i) => (
              <div key={i} className="mhw-detail">
                {line}
              </div>
            ))}
            {progress}
            {controls(view.controls.slice(0, plan.controls))}
          </>
        )}
      </>
    );
  }

  /** One row on a phone held upright: the name on top, the state as large as fits below it, with its buttons and switch. */
  function rowBody(): ReactNode {
    if (view.layout === 'button') {
      return (
        <div className="mhw-head mhw-button-row">
          {badge(40)}
          {titles(view.status === 'ok' ? view.subtitle : message, undefined, 2, nameFit(view.title, innerW - 40 - 10, 2, 15, 12))}
        </div>
      );
    }
    if (view.layout === 'answer') {
      return (
        <>
          {header(undefined, false, 30)}
          <div className="mhw-answer" style={{ WebkitLineClamp: 2 }}>
            {view.value ?? view.message ?? 'Tap to ask'}
          </div>
        </>
      );
    }
    const list = view.layout === 'list';
    const line = list ? (view.detail ?? view.subtitle) : (view.subtitle ?? view.detail);
    const shown = list ? [] : view.controls.slice(0, plan.controls);
    let extra: ReactNode = null;
    let room = innerW - (view.toggle ? TOGGLE + GAP : 0) - shown.length * (BUTTON + GAP);
    if (view.layout === 'forecast' && view.days?.length && innerW >= 160) {
      const days = Math.min(4, view.days.length, Math.floor((innerW - 70) / 40));
      room -= days * 40;
      extra = (
        <div className="mhw-days mhw-days-inline">
          {view.days.slice(0, days).map((day, i) => (
            <div key={i} className="mhw-day">
              <Svg path={icon(day.icon)} size={18} />
              <span className="mhw-day-high">{day.high}</span>
            </div>
          ))}
        </div>
      );
    } else if (view.layout === 'chart' && view.series && innerW >= 160) {
      room = Math.min(room, innerW * 0.45);
      extra = <Chart series={view.series} />;
    }
    // Unavailable or missing without a value: the reason takes the value's place, as on taller tiles.
    const text = list ? (view.value ?? view.message ?? '') : (bigText ?? '');
    const px = valueSize(text, list ? '' : (view.unit ?? ''), room, innerH - 34 - 4, list ? 20 : 28);
    return (
      <>
        <div className="mhw-head">
          {lead(34)}
          {titles(line, undefined, 1, rowName(view.title, innerW - 34 - 10, !line))}
        </div>
        <div className="mhw-value-line">
          {list ? (
            <div className="mhw-value">
              <span className="mhw-number mhw-number-words" style={{ fontSize: `${px}px` }}>
                {text}
              </span>
            </div>
          ) : (
            big(px, text)
          )}
          {extra}
          {controls(shown, true)}
          {toggle}
        </div>
        {!list && plan.bar ? bar(true) : null}
      </>
    );
  }

  /** Media: the artwork (and its colours behind everything), what is playing and the buttons that fit. */
  function media(): ReactNode {
    const art = pictureUrl && cls !== 'wide' ? pictureUrl : null;
    const title = view.value ?? view.title;
    if (cls === 'wide' || cls === 'short') {
      const thumb = art && innerW >= 180 ? innerH : 0;
      const shown = view.controls.slice(0, Math.min(view.controls.length, Math.max(1, Math.floor((innerW - thumb - (thumb ? 12 : 0) + GAP) / (BUTTON + GAP)))));
      return (
        <div className={`mhw-media mhw-media-row${pictureUrl ? ' has-art' : ''}`}>
          {pictureUrl ? <img className="mhw-backdrop" src={pictureUrl} alt="" /> : null}
          {thumb ? <img className="mhw-art" src={art!} alt="" style={{ width: thumb, height: thumb }} /> : null}
          <div className="mhw-media-text">
            {view.subtitle ? <span className="mhw-subtitle">{view.subtitle}</span> : null}
            <span className="mhw-title">{title}</span>
            {cls === 'short' ? controls(shown, true) : view.detail ? <span className="mhw-detail">{view.detail}</span> : null}
          </div>
          {cls === 'wide' ? controls(view.controls.slice(0, plan.controls), true) : null}
        </div>
      );
    }
    const narrow = innerW < 180;
    const side = art ? (narrow ? Math.min(innerW, innerH - 96) : Math.min(innerH, Math.round(innerW * 0.42))) : 0;
    const shown = view.controls.slice(0, Math.min(view.controls.length, Math.floor((innerW - (narrow ? 0 : side + 12) + GAP) / (BUTTON + GAP))));
    return (
      <div className={`mhw-media${narrow ? ' mhw-media-stack' : ''}${pictureUrl ? ' has-art' : ''}`}>
        {pictureUrl ? <img className="mhw-backdrop" src={pictureUrl} alt="" /> : null}
        {art && side >= 48 ? <img className="mhw-art" src={art} alt="" style={{ width: side, height: side }} /> : null}
        <div className="mhw-media-text">
          {view.subtitle ? <span className="mhw-subtitle">{view.subtitle}</span> : null}
          <span className={`mhw-title${narrow && side < 48 ? ' mhw-title-2' : ''}`}>{title}</span>
          {view.detail ? <span className="mhw-detail">{view.detail}</span> : null}
          {!narrow ? progress : null}
          {controls(shown)}
        </div>
      </div>
    );
  }

  const onClick = tap(view.tap);
  return (
    <div
      className={classes}
      style={style}
      aria-label={(cls === 'small' && (view.avatar || people)) || cls === 'tall' ? `${view.title}${reading ? `: ${reading}` : ''}` : undefined}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? (e) => (e.key === 'Enter' || e.key === ' ') && onClick() : undefined}
    >
      {body}
    </div>
  );
}

/** A list's rows; `icons` off in narrow cards, where the names need the room. */
function RowList({ rows, more, icons, icon, picture, onAction }: { rows: Row[]; more: number; icons: boolean; icon: (name: string) => string; picture?: (picture: Picture) => string | null; onAction?: (action: Action) => void }) {
  return (
    <ul className="mhw-rows">
      {rows.map((row) => {
        const src = row.picture && picture ? picture(row.picture) : null;
        return (
          <li
            key={row.id}
            className={`mhw-row mhw-tone-${row.tone ?? 'neutral'}${row.action && onAction ? ' is-tappable' : ''}`}
            onClick={
              row.action && onAction
                ? (e) => {
                    e.stopPropagation();
                    onAction(row.action!);
                  }
                : undefined
            }
          >
            {src ? <img className="mhw-row-picture" src={src} alt="" /> : row.icon && icons ? <Svg path={icon(row.icon)} size={18} /> : null}
            <span className="mhw-row-text">
              <span className="mhw-row-title">{row.title}</span>
              {row.detail ? <span className="mhw-row-detail">{row.detail}</span> : null}
            </span>
            {row.on !== undefined ? <span className={`mhw-switch mhw-switch-sm${row.on ? ' is-on' : ''}`} aria-hidden="true" /> : row.value ? <span className="mhw-row-value">{row.value}</span> : null}
          </li>
        );
      })}
      {more ? <li className="mhw-more">+{more} more</li> : null}
    </ul>
  );
}
