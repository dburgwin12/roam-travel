/**
 * A single-provider, personal-use facts importer. This is NOT a generic URL
 * preview service: requests are limited to Trip.com's exact public US activity
 * product path, with at most one same-product trailing-slash normalization, no query, credentials, or cookies. Only facts
 * and the canonical source link are returned, never photos or page prose.
 *
 * US terms: https://us.trip.com/contents/service-guideline/terms.html
 * Public product path is not disallowed by https://us.trip.com/robots.txt.
 */
import { lookup } from 'node:dns/promises';
import { request, type RequestOptions } from 'node:https';
import type { LookupFunction } from 'node:net';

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

export type TripcomFailureCode =
  | 'invalid_url' | 'dns_failed' | 'dns_rejected' | 'timeout' | 'network_failed'
  | 'provider_denied' | 'provider_rate_limited' | 'provider_redirect' | 'provider_http_error'
  | 'unsupported_content' | 'response_too_large' | 'metadata_missing';

export type TripcomRedirectKind = 'same_product_path_variant'|'same_product_parameters'|'same_product_loop'|'provider_access_page'|'other_provider_page'|'external_destination'|'missing_or_invalid';
/** Classify the location without returning tokens, raw headers or URLs. Only a
 * literal trailing-slash normalization of the exact product is followable. */
export function classifyTripcomRedirect(sourceUrl:string,requestPath:string,location:unknown):{kind:TripcomRedirectKind;safePath?:string}{
  const source=canonicalTripcomUrl(sourceUrl);
  if(!source||typeof location!=='string'||location.length>2048||/[\x00-\x20\x7f\\]/.test(location))return {kind:'missing_or_invalid'};
  try{
    const target=new URL(location,'https://'+HOST+requestPath);
    if(target.protocol!=='https:'||target.hostname!==HOST||target.username||target.password||target.port)return {kind:'external_destination'};
    const canonicalPath=new URL(source).pathname;
    if(target.pathname===canonicalPath||target.pathname===canonicalPath+'/'){
      if(target.search||target.hash)return {kind:'same_product_parameters'};
      if(target.pathname===requestPath)return {kind:'same_product_loop'};
      return {kind:'same_product_path_variant',safePath:target.pathname};
    }
    if(/(?:^|[/_-])(?:captcha|challenge|verify|verification|security|login|signin|sign-in|auth|account|risk|waf)(?:[/_.-]|$)/i.test(target.pathname))return {kind:'provider_access_page'};
    return {kind:'other_provider_page'};
  }catch{return {kind:'missing_or_invalid'};}
}

export interface TripcomFailure {
  ok: false;
  code: TripcomFailureCode;
  upstreamStatus?: number;
  networkCode?: string;
  redirectKind?: TripcomRedirectKind;
}

export type TripcomImportOutcome = { ok: true; imported: TripcomImportResult } | TripcomFailure;
type TripcomFetchOutcome = { ok: true; html: string } | TripcomFailure;

const NETWORK_CODES = new Set([
  'ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'ENETUNREACH', 'EHOSTUNREACH',
  'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'ABORT_ERR',
  'ERR_INVALID_IP_ADDRESS', 'ERR_INVALID_ARG_TYPE', 'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN',
  'ERR_TLS_HANDSHAKE_TIMEOUT', 'DEPTH_ZERO_SELF_SIGNED_CERT',
]);

function failure(code: TripcomFailureCode, options?: { upstreamStatus?: number; networkCode?: string }): TripcomFailure {
  return { ok: false, code, ...options };
}

function networkFailure(code: 'dns_failed' | 'network_failed', error: unknown, aborted: boolean): TripcomFailure {
  if (aborted) return failure('timeout');
  // Strict fixed vocabulary only; never surface raw errors, URLs, headers,
  // addresses, or provider response bodies.
  const raw = object(error)?.code;
  const networkCode = typeof raw === 'string' && NETWORK_CODES.has(raw) ? raw : undefined;
  if (networkCode === 'ETIMEDOUT' || networkCode === 'ABORT_ERR') return failure('timeout');
  return failure(code, networkCode ? { networkCode } : undefined);
}

/** Honor both lookup callback contracts used by Node net/TLS. */
export function createPinnedTripcomLookup(pinned: string): LookupFunction {
  return (hostname, options, callback) => {
    if (hostname !== HOST || !isPublicTripcomAddress(pinned)) {
      const error = Object.assign(new Error('Pinned provider address rejected'), { code: 'ERR_INVALID_IP_ADDRESS' });
      callback(error, options.all ? [] : '', 4);
      return;
    }
    // Node versions with automatic address-family selection may request all
    // addresses. Return the same single pinned address in the required shape.
    if (options.all) callback(null, [{ address: pinned, family: 4 }]);
    else callback(null, pinned, 4);
  };
}

/** Accept only the intended HTML response; report bounded reason codes. */
export function classifyTripcomResponse(status: number | undefined, headers: {
  'content-type'?: string;
  'content-encoding'?: string;
  'content-length'?: string;
}): TripcomFailure | null {
  if (status !== 200) {
    const validStatus = typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599;
    const options = validStatus ? { upstreamStatus: status } : undefined;
    if (status === 401 || status === 403) return failure('provider_denied', options);
    if (status === 429) return failure('provider_rate_limited', options);
    if (status !== undefined && status >= 300 && status < 400) return failure('provider_redirect', options);
    return failure('provider_http_error', options);
  }
  if (!/^text\/html\b/i.test(headers['content-type'] ?? '') ||
      (headers['content-encoding'] && headers['content-encoding'].trim().toLowerCase() !== 'identity')) {
    return failure('unsupported_content');
  }
  const rawSize = headers['content-length'];
  if (rawSize && (!/^\d+$/.test(rawSize) || Number(rawSize) > MAX_BYTES)) return failure('response_too_large');
  return null;
}

async function fetchPublicProduct(sourceUrl: string): Promise<TripcomFetchOutcome> {
  // Resolve once, validate all results, and pin that address throughout the
  // HTTPS request. Hostname/TLS verification remains against the official host.
  // Only one literal same-product slash normalization is allowed. No alternate
  // hosts, queries, cookies, sessions, access pages or retries.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let addresses;
    try {
      addresses = await Promise.race([
        lookup(HOST, { family: 4, all: true }),
        new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('timeout')), { once: true })),
      ]);
    } catch (error) {
      return networkFailure('dns_failed', error, controller.signal.aborted);
    }
    if (controller.signal.aborted) return failure('timeout');
    if (!addresses.length || addresses.some(result => result.family !== 4 || !isPublicTripcomAddress(result.address))) {
      return failure('dns_rejected');
    }
    const pinned = addresses[0].address;
    const fetchPath=(path:string,allowNormalization:boolean):Promise<TripcomFetchOutcome>=>new Promise<TripcomFetchOutcome>((resolve) => {
      // The HTTP request types omit this forwarded net connection option on
      // some Node type versions; the runtime accepts it.
      const connectionOptions: RequestOptions & { autoSelectFamily: boolean } = {
        protocol: 'https:',
        hostname: HOST,
        servername: HOST,
        family: 4,
        autoSelectFamily: false,
        port: 443,
        path,
        method: 'GET',
        agent: false,
        signal: controller.signal,
        lookup: createPinnedTripcomLookup(pinned),
        headers: {
          'User-Agent': 'RoamTravelLinkImport/1.0',
          'Accept': 'text/html',
          'Accept-Encoding': 'identity',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      };
      const req = request(connectionOptions, (res) => {
        const rejected = classifyTripcomResponse(res.statusCode, res.headers);
        if (rejected) {
          if(rejected.code==='provider_redirect'){
            const redirect=classifyTripcomRedirect(sourceUrl,path,res.headers.location);
            if(allowNormalization&&redirect.safePath){
              resolve(fetchPath(redirect.safePath,false));res.destroy();return;
            }
            resolve({...rejected,redirectKind:redirect.kind});
          }else resolve(rejected);
          // Never consume a denied response or follow a challenge, sign-in,
          // tracking/session query, different product or alternate host.
          res.destroy();
          return;
        }
        let total = 0;
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_BYTES) {
            resolve(failure('response_too_large'));
            res.destroy();
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.once('end', () => resolve({ ok: true, html: Buffer.concat(chunks).toString('utf8') }));
        res.once('error', (error) => resolve(networkFailure('network_failed', error, controller.signal.aborted)));
        res.once('aborted', () => resolve(failure(controller.signal.aborted ? 'timeout' : 'network_failed')));
      });
      req.once('error', (error) => resolve(networkFailure('network_failed', error, controller.signal.aborted)));
      req.end();
    });
    return await fetchPath(new URL(sourceUrl).pathname,true);
  } catch (error) {
    return networkFailure('network_failed', error, controller.signal.aborted);
  } finally {
    clearTimeout(timer);
  }
}

/** Detailed outcome keeps the fallback diagnosable without private data. */
export async function importTripcomActivityDetailed(raw: string): Promise<TripcomImportOutcome> {
  const sourceUrl = canonicalTripcomUrl(raw);
  if (!sourceUrl) return failure('invalid_url');
  const response = await fetchPublicProduct(sourceUrl);
  if (!response.ok) return response;
  const imported = parseTripcomActivity(response.html, sourceUrl);
  return imported ? { ok: true, imported } : failure('metadata_missing');
}

/** Backward-compatible helper for consumers that only need result or fallback. */
export async function importTripcomActivity(raw: string): Promise<TripcomImportResult | null> {
  const outcome = await importTripcomActivityDetailed(raw);
  return outcome.ok ? outcome.imported : null;
}
