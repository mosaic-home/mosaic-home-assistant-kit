import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Picture, Row, View } from '../view.ts';
import { detailRoom, detailUnder, faceGeometry, peopleGrid, peopleSpacing, personLayout, pileSize, rowDetail, type PeopleLevel } from './personLayout.ts';

type LoadPicture = ((picture: Picture) => string | null) | undefined;

interface FaceProps {
  initials: string;
  picture?: Picture | undefined;
  load: LoadPicture;
  /** Its width and height in px. */
  size: number;
  /** The SVG path of the mark on its corner. */
  badge?: string | undefined;
  className?: string;
}

/** A person's photo in a ring of the tone, or their initials when there is none or it fails to load. */
export function Face({ initials, picture, load, size, badge, className = '' }: FaceProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = picture && load ? load(picture) : null;
  const photo = src !== null && failed !== src;
  const { ring, gap, text, badge: mark } = faceGeometry(size);
  const style = {
    '--mhw-face': `${size}px`,
    '--mhw-face-ring': `${ring}px`,
    '--mhw-face-gap': `${gap}px`,
    '--mhw-face-text': `${text}px`,
    '--mhw-face-badge': `${mark}px`,
  } as CSSProperties;
  return (
    <span className={`mhw-face${badge ? ' has-badge' : ''} ${className}`.trimEnd()} style={style} aria-hidden="true">
      <span className="mhw-face-ring">{photo ? <img src={src} alt="" onError={() => setFailed(src)} /> : <span className="mhw-initials">{initials}</span>}</span>
      {badge ? (
        <span className="mhw-face-badge">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={badge} fill="currentColor" />
          </svg>
        </span>
      ) : null}
    </span>
  );
}

/** Overlapping faces for a row too short for names; "+3" stands for the ones it has no room for. */
export function FacePile({ rows, load, face, max }: { rows: Row[]; load: LoadPicture; face: number; max: number }) {
  const { shown, more } = pileSize(rows.length, max);
  return (
    <span className="mhw-pile" aria-hidden="true">
      {rows.slice(0, shown).map((row) => (
        <Face key={row.id} initials={row.initials ?? ''} picture={row.picture} load={load} size={face} className={`mhw-tone-${row.tone ?? 'neutral'}`} />
      ))}
      {more ? <Face initials={`+${more}`} load={undefined} size={face} className="mhw-tone-off" /> : null}
    </span>
  );
}

/** The widget about one person: their face first, as large as the size allows, then the name, the place and since when. */
export function PersonCard({ view, load, icon, widthDp, heightDp }: { view: View; load: LoadPicture; icon: (name: string) => string; widthDp: number; heightDp: number }) {
  const avatar = view.avatar!;
  const layout = personLayout(widthDp, heightDp, view.value ?? '', view.unit ?? '');
  const face = <Face initials={avatar.initials} picture={avatar.picture} load={load} size={layout.face} badge={avatar.badge ? icon(avatar.badge) : undefined} />;
  const detail = view.detail ?? view.message;
  const reading = (
    <>
      {view.value ? (
        <span className="mhw-value">
          <span className="mhw-number" style={{ fontSize: layout.value }}>
            {view.value}
          </span>
          {view.unit ? <span className="mhw-unit">{view.unit}</span> : null}
        </span>
      ) : null}
      {detail ? <span className="mhw-detail">{detail}</span> : null}
    </>
  );
  if (layout.kind === 'header') {
    return (
      <>
        <span className="mhw-head">
          {face}
          <span className="mhw-titles">
            <span className="mhw-title">{view.title}</span>
            {view.subtitle ? <span className="mhw-subtitle">{view.subtitle}</span> : null}
          </span>
        </span>
        {reading}
      </>
    );
  }
  return (
    <div className={`mhw-person mhw-person-${layout.kind}`}>
      {face}
      <span className="mhw-person-text">
        <span className="mhw-title">{view.title}</span>
        {reading}
      </span>
    </div>
  );
}

/** A short state in a pill coloured by the row's tone. */
function Chip({ label, tone }: { label: string; tone: string }) {
  return <span className={`mhw-chip mhw-tone-${tone}`}>{label}</span>;
}

/**
 * A person with a chip: `full` shows the name, the detail under it and the chip at the end; `named` the name with
 * the chip under it, and the detail beside the chip (or under it, on a tall line); `brief` the face and the chip
 * only. The detail is shown whole or not at all (`rowDetail`).
 */
function ChipRow({ row, load, level, columnDp, line, face }: { row: Row; load: LoadPicture; level: PeopleLevel; columnDp: number; line: number; face: number }) {
  const tone = row.tone ?? 'neutral';
  const chip = row.chip ? <Chip label={row.chip} tone={tone} /> : null;
  const label = [row.title, row.chip, row.detail, row.since].filter(Boolean).join(', ');
  const height = { height: `${line}px` };
  if (level === 'stack') {
    return (
      <li className={`mhw-people-row mhw-people-stack mhw-tone-${tone}`} aria-label={label}>
        <Face initials={row.initials ?? ''} picture={row.picture} load={load} size={30} />
        {chip}
      </li>
    );
  }
  const shown = rowDetail(row.detail ?? '', row.since ?? '', detailRoom(level, columnDp, face, row.chip ?? '', line));
  const detail = shown ? <span className="mhw-row-detail">{shown}</span> : null;
  const under = detailUnder(level, line);
  return (
    <li className={`mhw-people-row mhw-tone-${tone}`} aria-label={label} style={height}>
      <Face initials={row.initials ?? ''} picture={row.picture} load={load} size={face} />
      <span className="mhw-row-text">
        {level === 'brief' ? null : <span className="mhw-row-title">{row.title}</span>}
        {level === 'full' ? (
          detail
        ) : (
          <span className="mhw-row-line">
            {chip}
            {level === 'named' && !under ? detail : null}
          </span>
        )}
        {under ? detail : null}
      </span>
      {level === 'full' ? chip : null}
    </li>
  );
}

/** Several people: a line each, in two columns when that shows everyone; the header goes when the lines need its room. */
export function PeopleList({ rows, load, header, widthDp, heightDp }: { rows: Row[]; load: LoadPicture; header: ReactNode; widthDp: number; heightDp: number }) {
  const chips = rows.some((row) => Boolean(row.chip));
  const grid = peopleGrid(rows.length, widthDp, heightDp, chips);
  const { line, face } = peopleSpacing(grid, rows.length, heightDp, chips);
  const columnDp = (widthDp - 24 - (grid.columns - 1) * 12) / grid.columns;
  const cells = grid.columns * grid.lines;
  const named = rows.length > cells ? cells - 1 : rows.length;
  return (
    <>
      {grid.header ? header : null}
      <ul className="mhw-people" style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))` }}>
        {rows.slice(0, named).map((row) => {
          if (chips) return <ChipRow key={row.id} row={row} load={load} level={grid.level} columnDp={columnDp} line={line} face={face} />;
          const detail = grid.brief ? (row.brief ?? row.value) : row.detail;
          return (
            <li key={row.id} className={`mhw-people-row mhw-tone-${row.tone ?? 'neutral'}`}>
              <Face initials={row.initials ?? ''} picture={row.picture} load={load} size={30} />
              <span className="mhw-row-text">
                <span className="mhw-row-title">{row.title}</span>
                {detail ? <span className="mhw-row-detail">{detail}</span> : null}
              </span>
              {!grid.brief && row.value ? <span className="mhw-row-value">{row.value}</span> : null}
            </li>
          );
        })}
        {named < rows.length ? (
          <li className="mhw-people-row">
            <FacePile rows={rows.slice(named)} load={load} face={30} max={grid.level === 'stack' ? 2 : grid.brief ? 4 : 6} />
          </li>
        ) : null}
      </ul>
    </>
  );
}
