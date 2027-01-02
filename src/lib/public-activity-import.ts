/**
 * Deterministic, optional metadata import from the official English Wikipedia
 * Action API. No AI, generic scraping, image downloading, or arbitrary URL fetch.
 *
 * MediaWiki's documented description API: https://www.mediawiki.org/wiki/API:Query
 * Only the article title and short description are imported. The description is
 * attributed with its source article and license.
 */

const WIKI_HOST = 'en.wikipedia.org';
const TIMEOUT_MS = 5000;
const MAX_RESPONSE_CHARS = 20_000;

/** Build a request to a fixed official endpoint, never to the user's raw URL. */
export function wikipediaActivityRequest(raw: string): URL | null {
  const input = raw.trim();
  if (!input || input.length > 2048 || /[\x00-\x20\x7f\\]/.test(input)) return null;
  try {
    const source = new URL(input);
    if (source.protocol !== 'https:' || source.hostname !== WIKI_HOST ||
        source.username || source.password || source.port) return null;

    const match = /^\/wiki\/([^/]+)$/.exec(source.pathname);
    if (!match) return null;
    const decoded = decodeURIComponent(match[1]);
    if (/[\x00-\x1f\x7f]/.test(decoded)) return null;
    const title = decoded.replace(/_/g, ' ').trim();

    // Reject namespaces (e.g. Special, File, User), multiple titles, encoded
    // separators and control characters. Only a single ordinary page title.
    if (!title || title.length > 250 || /[\x00-\x1f\x7f:|\\/?#@]/.test(title) ||
        /\u202A|\u202B|\u202D|\u202E|\u2066|\u2067|\u2068|\u2069/.test(title)) return null;

    const api = new URL('https://' + WIKI_HOST + '/w/api.php');
    api.search = new URLSearchParams({
      action: 'query',
      prop: 'description',
      titles: title,
      redirects: '1',
      format: 'json',
      formatversion: '2',
      origin: '*',
    }).toString();
    return api;
  } catch {
    return null;
  }
}

type WikiPage = {
  pageid?: unknown;
  ns?: unknown;
  missing?: unknown;
  invalid?: unknown;
  title?: unknown;
  description?: unknown;
};

function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length > max || /[<>\x00-\x1f\x7f]/.test(cleaned)) return undefined;
  return cleaned;
}

export async function importPublicActivity(raw: string): Promise<{ name?: string; description?: string } | null> {
  const api = wikipediaActivityRequest(raw);
  if (!api) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(api.toString(), {
      method: 'GET',
      redirect: 'error',
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok || Number(response.headers.get('content-length') || 0) > MAX_RESPONSE_CHARS) return null;
    const body = await response.text();
    if (body.length > MAX_RESPONSE_CHARS) return null;

    const data = JSON.parse(body) as { error?: unknown; query?: { pages?: WikiPage[] } };
    const pages = data.query?.pages;
    if (data.error || !Array.isArray(pages) || pages.length !== 1) return null;
    const page = pages[0];
    if (typeof page.pageid !== 'number' || page.pageid < 1 || page.ns !== 0 ||
        page.missing !== undefined || page.invalid !== undefined) return null;

    const name = cleanText(page.title, 200);
    if (!name) return null;
    const short = cleanText(page.description, 220);
    // Short factual description only. Retain attribution and the canonical
    // article URL, rather than copying article prose or third-party images.
    const description = short && short.split(/\s+/).length <= 24
      && !/[\x00-\x1f\x7f|\\/?#@:]/.test(name)
      ? `${short}\nSource: Wikipedia (CC BY-SA 4.0), https://${WIKI_HOST}/wiki/${encodeURIComponent(name.replace(/ /g, '_'))}`
      : undefined;
    return { name, ...(description ? { description } : {}) };
  } catch {
    // Offline, unsupported provider, missing article or upstream failure:
    // let the traveler enter the details manually, without a synthetic result.
    return null;
  } finally {
    clearTimeout(timer);
  }
}
