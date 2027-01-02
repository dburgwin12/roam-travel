/**
 * A single-provider, personal-use facts importer. This is NOT a generic URL
 * preview service: requests are limited to Trip.com's exact public US activity
 * product path, with no redirects, query, credentials, or cookies. Only facts
 * and the canonical source link are returned, never photos or page prose.
 *
 * US terms: https://us.trip.com/contents/service-guideline/terms.html
 * Public product path is not disallowed by https://us.trip.com/robots.txt.
 */
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';

const HOST = 'us.trip.com';
const TIMEOUT_MS = 7500;
const MAX_BYTES = 1_500_000;
const MAX_JSON_CHARS = 500_000;

type JsonObject = Record<string, unknown>;
export interface TripcomDetails {
  name: string;
  price?: number;
  currency?: string;
  priceBasis?: 'per_person' | 'total' | 'unspecified';
  priceQualifier?: 'from' | 'exact';
  location?: string;
  duration?: string;
}
export interface TripcomImportResult {
  details: TripcomDetails;
  source: 'Trip.com';
  sourceUrl: string;
}

export function canonicalTripcomUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  // Validate the raw spelling, not a URL parser's potentially normalized path.
  const match = /^https:\/\/us\.trip\.com\/things-to-do\/detail\/([1-9]\d{0,19})$/.exec(raw.trim());
  if (!match) return null;
  return `https://${HOST}/things-to-do/detail/${match[1]}`;
}

function object(value: unknown): JsonObject | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
}

function field(value: unknown, ...path: (string | number)[]): unknown {
  for (const key of path) {
    if (typeof key === 'number') value = Array.isArray(value) ? value[key] : undefined;
    else value = object(value)?.[key];
  }
  return value;
}

function safeText(value: unknown, max = 200): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (!trimmed || trimmed.length > max || /[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(trimmed)) return undefined;
  return trimmed;
}

function validPrice(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : typeof value === 'string' && /^\d+(?:\.\d{1,2})?$/.test(value) ? Number(value) : NaN;
  return Number.isFinite(number) && number >= 0 && number <= 1_000_000 ? number : undefined;
}

function currency(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : undefined;
}

function productIdMatches(value: unknown, id: string): boolean {
  return (typeof value === 'string' || (typeof value === 'number' && Number.isSafeInteger(value))) && String(value) === id;
}

function typeMatches(value: unknown, type: string): boolean {
  return value === type || (Array.isArray(value) && value.includes(type));
}

function decodeJsonScripts(html: string, attribute: RegExp): unknown[] {
  const documents: unknown[] = [];
  // Match only explicitly labelled JSON script elements, not arbitrary JS.
  for (const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!attribute.test(script[1]) || script[2].length > MAX_JSON_CHARS) continue;
    try { documents.push(JSON.parse(script[2])); } catch { /* No executable JavaScript. */ }
    if (documents.length >= 8) break;
  }
  return documents;
}

function jsonLdNodes(doc: unknown): unknown[] {
  if (Array.isArray(doc)) return doc.slice(0, 50);
  const graph = object(doc)?.['@graph'];
  return Array.isArray(graph) ? graph.slice(0, 50) : [doc];
}

function safeDuration(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  // Only explicitly structured duration values, with conventional ISO or
  // human-readable units. Never infer duration from departure times/packages.
  if (/^PT(?=\d)(?:\d{1,3}H)?(?:\d{1,3}M)?$/.test(trimmed)) {
    const match = /^PT(?:(\d{1,3})H)?(?:(\d{1,3})M)?$/.exec(trimmed);
    const hours = Number(match?.[1] ?? 0);
    const mins = Number(match?.[2] ?? 0);
    return [hours ? `${hours} hr` : '', mins ? `${mins} min` : ''].filter(Boolean).join(' ') || undefined;
  }
  return /^(?:\d{1,3}(?:\.\d)?\s*(?:hours?|hrs?|minutes?|mins?|days?))(?:\s+\d{1,3}\s*(?:minutes?|mins?))?$/i.test(trimmed) ? trimmed : undefined;
}

/** Parse only product-specific structured metadata where the ID matches. */
export function parseTripcomActivity(html: string, rawUrl: string): TripcomImportResult | null {
  const sourceUrl = canonicalTripcomUrl(rawUrl);
  if (!sourceUrl || html.length > MAX_BYTES) return null;
  const id = sourceUrl.slice(sourceUrl.lastIndexOf('/') + 1);
  const nodes = decodeJsonScripts(html, /\btype\s*=\s*["']application\/ld\+json["']/i).flatMap(jsonLdNodes);
  const product = nodes.map(object).find(node => node && typeMatches(node['@type'], 'Product') && productIdMatches(node.sku, id) && node['@id'] === sourceUrl + '#product');
  const name = safeText(product?.name);
  if (!product || !name) return null;
  const details: TripcomDetails = { name };

  const offers = object(product.offers);
  if (offers && offers.url === sourceUrl && (typeMatches(offers['@type'], 'AggregateOffer') || typeMatches(offers['@type'], 'Offer'))) {
    const aggregate = typeMatches(offers['@type'], 'AggregateOffer');
    const price = validPrice(aggregate ? offers.lowPrice : offers.price);
    const code = currency(offers.priceCurrency);
    if (price !== undefined && price > 0 && code && !(typeof offers.availability==='string' && /(?:SoldOut|OutOfStock|Discontinued)/i.test(offers.availability))) {
      details.price = price;
      details.currency = code;
      details.priceQualifier = aggregate ? 'from' : 'exact';
      // A price unit is only inferred from an explicit unit tied to this product.
      details.priceBasis = 'unspecified';
    }
  }

  // The public product page also embeds structured page data. Read only the
  // product record corresponding to this listing; never traverse unrelated
  // recommendations or copy free-form description, image or customer data.
  for (const data of decodeJsonScripts(html, /\bid\s*=\s*["']__NEXT_DATA__["']/i)) {
    const products = field(data, 'props', 'pageProps', 'initialState', '__STATE_MAP__', 'PageModel', 'ds', 'getProductInfo');
    if (!Array.isArray(products)) continue;
    const exact = products.slice(0, 12).map(object).find(item => item && productIdMatches(item.productId, id));
    if (!exact) continue;
    const unit = field(exact, 'priceInfo', 'priceUnit');
    if (details.price !== undefined && unit === 'person') details.priceBasis = 'per_person';
    if (details.price !== undefined && (unit === 'group' || unit === 'total')) details.priceBasis = 'total';

    const listedDestinations = field(exact, 'cityInfo', 'destinationInfos');
    if (Array.isArray(listedDestinations) && listedDestinations.length === 1) {
      const location = safeText(field(listedDestinations, 0, 'enName'), 150) ?? safeText(field(listedDestinations, 0, 'name'), 150);
      if (location) details.location = location;
    }
    const duration = safeDuration(field(exact, 'basicInfo', 'duration')) ?? safeDuration(field(exact, 'duration'));
    if (duration) details.duration = duration;
    break;
  }

  // Only use an explicitly labeled destination breadcrumb with the same listing
  // as its final element, and omit it when ambiguous.
  if (!details.location) {
    const breadcrumb = nodes.map(object).find(node => node && typeMatches(node['@type'], 'BreadcrumbList') && node['@id'] === sourceUrl + '#breadcrumb');
    const elements = breadcrumb?.itemListElement;
    if (Array.isArray(elements) && elements.length >= 3 && elements.length <= 10 &&
        field(elements[elements.length - 1], 'item', '@id') === sourceUrl) {
      const label = safeText(field(elements, 1, 'name'), 160);
      const match = label && /^(.+?) local experience$/i.exec(label);
      if (match) details.location = match[1];
    }
  }
  const structuredDuration = safeDuration(product.duration);
  if (structuredDuration && !details.duration) details.duration = structuredDuration;
  return { details, source: 'Trip.com', sourceUrl };
}

/** Allow only globally routable IPv4 addresses; never connect to a private IP. */
export function isPublicTripcomAddress(address: string): boolean {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address)) return false;
  const [a,b,c,d] = address.split('.').map(Number);
  if ([a,b,c,d].some(part => part < 0 || part > 255)) return false;
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

async function fetchPublicProduct(sourceUrl: string): Promise<string | null> {
  // Resolve once, validate all results, and pin that address throughout the
  // HTTPS request. Hostname/TLS verification remains against the official host.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const addresses = await Promise.race([
      lookup(HOST, { family: 4, all: true }),
      new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('timeout')), { once: true })),
    ]);
    if (!addresses.length || addresses.some(result => !isPublicTripcomAddress(result.address))) return null;
    if (controller.signal.aborted) return null;
    const pinned = addresses[0].address;
    return await new Promise<string | null>((resolve) => {
      const path = new URL(sourceUrl).pathname;
      const req = request({
        protocol: 'https:',
        hostname: HOST,
        servername: HOST,
        family: 4,
        port: 443,
        path,
        method: 'GET',
        agent: false,
        signal: controller.signal,
        lookup: (_host, _options, callback) => callback(null, pinned, 4),
        headers: {
          'User-Agent': 'RoamTravelLinkImport/1.0',
          'Accept': 'text/html',
          'Accept-Encoding': 'identity',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      }, (res) => {
        // No redirects, retry loops, session cookies, or anti-bot bypass.
        const size = Number(res.headers['content-length'] || 0);
        if (res.statusCode !== 200 || !/^text\/html\b/i.test(res.headers['content-type'] ?? '') ||
            (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity') ||
            size > MAX_BYTES) {
          res.destroy();
          resolve(null);
          return;
        }
        let total = 0;
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_BYTES) {
            res.destroy();
            req.destroy();
            resolve(null);
            return;
          }
          chunks.push(chunk);
        });
        res.once('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        res.once('error', () => resolve(null));
        res.once('aborted', () => resolve(null));
      });
      req.once('error', () => resolve(null));
      req.end();
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function importTripcomActivity(raw: string): Promise<TripcomImportResult | null> {
  const sourceUrl = canonicalTripcomUrl(raw);
  if (!sourceUrl) return null;
  const html = await fetchPublicProduct(sourceUrl);
  return html ? parseTripcomActivity(html, sourceUrl) : null;
}
