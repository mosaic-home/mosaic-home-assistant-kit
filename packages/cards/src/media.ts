import { bestList, firstNumber, firstText, imageUrl, isObj, webUrl } from './data.ts';
import { IMAGE_KEYS } from './links.ts';
import { MAX_MEDIA_ITEMS, type MediaItem } from './model.ts';

const TITLE_KEYS = ['title', 'name', 'track', 'album', 'show'];
/** Who made it: an artist, the show an episode belongs to, a director. */
const BY_KEYS = ['artist', 'artists', 'albumArtist', 'album_artist', 'author', 'show', 'series', 'grandparentTitle', 'director', 'creator', 'channel'];
const YEAR_KEYS = ['year', 'releaseYear', 'release_year'];
const LENGTH_KEYS = ['duration', 'durationMs', 'duration_ms', 'length', 'runtime', 'runtimeMinutes', 'runtimeMin', 'runtime_min'];
const TEXT_KEYS = ['overview', 'summary', 'description', 'synopsis', 'plot', 'tagline'];
const RATING_KEYS = ['rating', 'score', 'voteAverage', 'vote_average', 'audienceRating', 'imdbRating'];
const GENRE_KEYS = ['genres', 'genre'];
const PAGE_KEYS = ['trailer', 'trailerUrl', 'trailer_url', 'url', 'link', 'href', 'homepage'];
/** Yes/no keys saying the person's own library or server has it: `available`, `inLibrary`, `in<Server>`. */
const AVAILABLE_KEY = /^(available|playable|downloaded|owned|in[A-Z][A-Za-z]*|in_[a-z_]+)$/;
const ELSEWHERE_KEYS = ['streaming', 'streamingOn', 'providers', 'watchProviders', 'watch_providers', 'availableOn', 'services'];

/** Where playback stopped: milliseconds when the key says so (or the number is large), seconds otherwise. */
const OFFSET_KEYS = ['viewOffsetMs', 'viewOffset', 'view_offset', 'resumePositionMs', 'resumePosition', 'positionMs', 'position', 'playbackPosition'];

/** How far in the person got, with the time left; nothing at the very start or end. */
function resume(record: Record<string, unknown>): { progress: number; left: string } | null {
  const total = minutes(record);
  if (total === null) return null;
  for (const key of OFFSET_KEYS) {
    const value = firstNumber(record, [key]);
    if (value === null || value <= 0) continue;
    const at = /ms$/i.test(key) || value > 100_000 ? value / 60_000 : value / 60;
    const progress = Math.round((at / total) * 100);
    if (progress < 1 || progress > 97) return null;
    const left = Math.max(1, Math.round(total - at));
    return { progress, left: left >= 60 ? `${Math.floor(left / 60)} h ${left % 60} min left` : `${left} min left` };
  }
  return null;
}

/** An entry that names the library it is in ("Films") is in the person's own library. */
const LIBRARY_KEYS = ['library', 'libraryId', 'librarySectionTitle', 'librarySectionID', 'library_name'];

function available(record: Record<string, unknown>): boolean | null {
  const flags = Object.entries(record).filter(
    ([key, v]) => typeof v === 'boolean' && AVAILABLE_KEY.test(key) && !/progress|queue|watchlist|stock/i.test(key),
  );
  if (flags.length) return flags.some(([, v]) => v === true);
  return LIBRARY_KEYS.some((key) => record[key] !== undefined && record[key] !== null && record[key] !== '') ? true : null;
}
const EPISODE_KEYS = ['episode', 'episodeNumber', 'season'];
/** At least one of these says the entry is something to watch or listen to. */
const MEDIA_KEYS = [...BY_KEYS, ...YEAR_KEYS, ...LENGTH_KEYS, ...EPISODE_KEYS, 'album', 'genre', 'genres', 'mediaType', 'media_type', 'contentRating'];

function names(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value)) {
    const list = value.map((v) => (typeof v === 'string' ? v : isObj(v) && typeof v.name === 'string' ? v.name : null)).filter(Boolean);
    return list.length ? list.slice(0, 3).join(', ') : null;
  }
  if (isObj(value) && typeof value.name === 'string') return value.name;
  return null;
}

/** "3:42", "1 h 52 min": lengths in seconds, milliseconds or minutes, as the key suggests. */
function length(record: Record<string, unknown>): string | null {
  for (const key of LENGTH_KEYS) {
    const value = firstNumber(record, [key]);
    if (value === null || value <= 0) continue;
    let seconds = value;
    if (/ms$/i.test(key) || value > 100_000) seconds = value / 1000;
    else if (/runtime|minutes/i.test(key)) seconds = value * 60;
    seconds = Math.round(seconds);
    if (seconds >= 3600) return `${Math.floor(seconds / 3600)} h ${Math.round((seconds % 3600) / 60)} min`;
    if (seconds >= 600 && /runtime|minutes/i.test(key)) return `${Math.round(seconds / 60)} min`;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
  const text = firstText(record, LENGTH_KEYS, 16);
  return text && !/^\d+$/.test(text) ? text : null;
}

const TYPE_KEYS = ['mediaType', 'media_type', 'type', 'kind', 'media_content_type', 'library'];
const VIDEO_TYPE = /\b(movie|movies|film|films|show|shows|tv|tvshow|episode|episodes|series|season|video|videos|trailer)\b/i;
const MUSIC_TYPE = /\b(track|tracks|song|songs|music|album|albums|artist|artists|audio|playlist|podcast)\b/i;
/** Who sang or played it: a sure sign of music. */
const MUSIC_KEYS = ['artist', 'artists', 'albumArtist', 'album_artist', 'album'];
/** A show, a season or a director: something to watch. */
const VIDEO_KEYS = ['show', 'series', 'grandparentTitle', 'director', 'season', 'seasonNumber', 'episode', 'episodeNumber', 'contentRating'];

const present = (record: Record<string, unknown>, keys: string[]) =>
  keys.some((key) => record[key] !== undefined && record[key] !== null && record[key] !== '');

/** Length in minutes, from whichever length key the entry has (seconds, milliseconds or minutes). */
function minutes(record: Record<string, unknown>): number | null {
  for (const key of LENGTH_KEYS) {
    const value = firstNumber(record, [key]);
    if (value === null || value <= 0) continue;
    if (/ms$/i.test(key) || value > 100_000) return value / 60_000;
    if (/runtime|minutes/i.test(key)) return value;
    return value / 60;
  }
  return null;
}

/** Music or video, from an explicit type, then the keys only one of them has, then a long runtime with a year. */
function mediaKind(record: Record<string, unknown>): MediaItem['kind'] {
  for (const key of TYPE_KEYS) {
    const value = record[key];
    if (typeof value !== 'string') continue;
    if (VIDEO_TYPE.test(value)) return 'video';
    if (MUSIC_TYPE.test(value)) return 'music';
  }
  if (present(record, MUSIC_KEYS)) return 'music';
  if (present(record, VIDEO_KEYS)) return 'video';
  const length = minutes(record);
  if (present(record, YEAR_KEYS) && length !== null && length >= 40) return 'video';
  return null;
}

function toMediaItem(value: unknown): MediaItem | null {
  if (!isObj(value)) return null;
  if (!MEDIA_KEYS.some((key) => value[key] !== undefined && value[key] !== null && value[key] !== '')) return null;
  const title = firstText(value, TITLE_KEYS, 160);
  if (!title) return null;
  let subtitle: string | null = null;
  for (const key of BY_KEYS) {
    const found = names(value[key]);
    if (found && found !== title) {
      subtitle = found.slice(0, 120);
      break;
    }
  }
  const season = firstNumber(value, ['season', 'seasonNumber']);
  const episode = firstNumber(value, ['episode', 'episodeNumber']);
  const meta = [
    season !== null && episode !== null ? `S${season} E${episode}` : null,
    firstText(value, YEAR_KEYS, 8),
    length(value),
  ].filter(Boolean);
  return {
    title,
    subtitle,
    meta: meta.length ? meta.join(' · ') : null,
    image: imageUrl(firstText(value, IMAGE_KEYS, 1000)),
    kind: mediaKind(value),
    ...details({
      text: firstText(value, TEXT_KEYS, 280),
      rating: rating(value),
      genres: GENRE_KEYS.map((key) => names(value[key])).find(Boolean)?.slice(0, 60) ?? null,
      url: webUrl(firstText(value, PAGE_KEYS, 1000)),
      available: available(value),
      elsewhere: ELSEWHERE_KEYS.map((key) => names(value[key])).find(Boolean)?.slice(0, 80) ?? null,
      progress: resume(value)?.progress ?? null,
      left: resume(value)?.left ?? null,
    }),
  };
}

/** The optional details that are there, so an entry without them stays as short as before. */
export function details(found: Pick<MediaItem, 'text' | 'rating' | 'genres' | 'url' | 'available' | 'elsewhere' | 'progress' | 'left'>): Partial<MediaItem> {
  return Object.fromEntries(Object.entries(found).filter(([, v]) => v !== null && v !== undefined));
}

/** A score out of 10; scores out of 100 (and percentages) are scaled down. */
function rating(record: Record<string, unknown>): number | null {
  const value = firstNumber(record, RATING_KEYS);
  if (value === null || value <= 0) return null;
  const out10 = value > 10 && value <= 100 ? value / 10 : value;
  return out10 <= 10 ? Math.round(out10 * 10) / 10 : null;
}

/** Tracks, albums, films or shows: lists of at least two titled entries that look like media. */
export function findMedia(data: unknown, used: Set<unknown> = new Set()): MediaItem[] {
  const found = bestList(data, toMediaItem, 2, used);
  if (!found) return [];
  used.add(found.source);
  return found.items.slice(0, MAX_MEDIA_ITEMS);
}
