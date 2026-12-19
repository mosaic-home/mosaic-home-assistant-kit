import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Picture, Row, View } from '../view.ts';
import { faceGeometry, peopleGrid, personLayout, pileSize } from './personLayout.ts';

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

/** Several people: a line each, in two columns when that shows everyone; the header goes when the lines need its room. */
export function PeopleList({ rows, load, header, widthDp, heightDp }: { rows: Row[]; load: LoadPicture; header: ReactNode; widthDp: number; heightDp: number }) {
  const grid = peopleGrid(rows.length, widthDp, heightDp);
  const cells = grid.columns * grid.lines;
  const named = rows.length > cells ? cells - 1 : rows.length;
  return (
    <>
      {grid.header ? header : null}
      <ul className="mhw-people" style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))` }}>
        {rows.slice(0, named).map((row) => {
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
            <FacePile rows={rows.slice(named)} load={load} face={30} max={grid.brief ? 4 : 6} />
          </li>
        ) : null}
      </ul>
    </>
  );
}
