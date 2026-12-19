import { bestList, firstText, imageUrl, isObj, webUrl } from './data.ts';
import { MAX_LINK_ITEMS, type LinkItem } from './model.ts';

export const TITLE_KEYS = ['title', 'headline', 'name'];
export const URL_KEYS = ['url', 'link', 'href', 'permalink'];
export const IMAGE_KEYS = [
  'image',
  'imageUrl',
  'image_url',
  'urlToImage',
  'thumbnail',
  'thumbnailUrl',
  'thumbnail_url',
  'picture',
  'poster',
  'posterUrl',
  'poster_url',
  'artwork',
  'art',
  'cover',
];
const SOURCE_KEYS = ['source', 'publisher', 'site', 'siteName', 'domain', 'author', 'channel'];
const TEXT_KEYS = ['snippet', 'description', 'summary', 'text', 'excerpt', 'overview'];
const DATE_KEYS = ['publishedAt', 'published_at', 'published', 'pubDate', 'date', 'time', 'updated', 'age'];

function toLinkItem(value: unknown): LinkItem | null {
  if (!isObj(value)) return null;
  const title = firstText(value, TITLE_KEYS, 200);
  if (!title) return null;
  const url = webUrl(firstText(value, URL_KEYS, 1000));
  const image = imageUrl(firstText(value, IMAGE_KEYS, 1000));
  if (!url && !image) return null;
  return {
    title,
    url,
    image,
    source: firstText(value, SOURCE_KEYS, 60),
    text: firstText(value, TEXT_KEYS, 280),
    at: firstText(value, DATE_KEYS, 40),
  };
}

/** The longest list in the data whose entries are mostly titled, linked items. */
export function findLinks(data: unknown, used: Set<unknown> = new Set()): LinkItem[] {
  const found = bestList(data, toLinkItem, 2, used);
  if (!found) return [];
  used.add(found.source);
  const seen = new Set<string>();
  return found.items
    .filter((item) => {
      const key = item.url ?? item.title;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_LINK_ITEMS);
}
