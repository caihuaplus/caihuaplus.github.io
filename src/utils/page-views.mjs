const counterOrigin = 'https://caihuaplus.goatcounter.com';
const blogOrigin = 'https://caihuaplus.github.io';
const counterStart = '2026-12-09';

export function articlePath(slug) {
  return `/blog/${encodeURIComponent(slug)}/`;
}

export function isLiveArticle(location, path) {
  return location.origin === blogOrigin && location.pathname === path;
}

export function parsePageViewCount(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const raw = String(value);
  if (!/^(?:\d+|\d{1,3}(?:[,.\u00a0\u202f ]\d{3})+)$/.test(raw)) return null;
  const count = Number(raw.replace(/[,.\u00a0\u202f ]/g, ''));
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

export async function readPageViews(path, fetcher = fetch) {
  try {
    const counterPath = path.replace(/\/$/, '');
    const url = `${counterOrigin}/counter/${encodeURIComponent(counterPath)}.json?start=${counterStart}`;
    const response = await fetcher(url);
    if (response.status === 404) return { status: 'missing' };
    if (!response.ok) return { status: 'error' };
    const count = parsePageViewCount((await response.json()).count);
    return count === null ? { status: 'error' } : { status: 'ok', count };
  } catch {
    return { status: 'error' };
  }
}
