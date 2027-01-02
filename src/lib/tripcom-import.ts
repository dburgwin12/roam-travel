/**
 * A single-provider, personal-use facts importer. This is NOT a generic URL
 * preview service: requests are limited to Trip.com's exact public US activity
 * product path. At most one normal, explicitly same-product slash or official
 * www.trip.com x-default redirect is allowed, without query, credentials, or cookies. Only facts
 * and the canonical source link are returned, never photos or page prose.
 *
 * US terms: https://us.trip.com/contents/service-guideline/terms.html
 * Public product path is not disallowed by https://us.trip.com/robots.txt.
 */
import { lookup } from 'node:dns/promises';
import { request, type RequestOptions } from 'node:https';
import type { LookupFunction } from 'node:net';

const HOST = 'us.trip.com';
const ALTERNATE_HOST = 'www.trip.com';
const BARE_HOST = 'trip.com';
type AllowedFetchHost = typeof HOST|typeof ALTERNATE_HOST;
function isAllowedFetchHost(value:unknown):value is AllowedFetchHost{return value===HOST||value===ALTERNATE_HOST;}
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

/** The effective response URL must be a literal, public product URL for
 * the original requested ID, on the US or published x-default host. */
function sameProductResponseUrl(raw:unknown,id:string):{host:AllowedFetchHost;path:string;url:string}|null{
  if(typeof raw!=='string'||raw.length>200)return null;
  const match=/^https:\/\/(us\.trip\.com|www\.trip\.com)(\/things-to-do\/detail\/([1-9]\d{0,19})\/?)$/.exec(raw);
  if(!match||match[3]!==id||!isAllowedFetchHost(match[1]))return null;
  return {host:match[1],path:match[2],url:raw};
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
export function parseTripcomActivity(html: string, rawUrl: string, responseUrl?:string): TripcomImportResult | null {
  const requested = canonicalTripcomUrl(rawUrl);
  if (!requested || html.length > MAX_BYTES) return null;
  const id = requested.slice(requested.lastIndexOf('/') + 1);
  const response=sameProductResponseUrl(responseUrl??requested,id);
  if(!response)return null;
  // Metadata may canonically remove or retain the literal trailing slash.
  // Require product, offers, and attribution on the actual response host;
  // never relabel a different locale's currency or unrelated product.
  const plain='https://'+response.host+'/things-to-do/detail/'+id;
  const canonicalVariants=new Set([plain,plain+'/']);
  const nodes = decodeJsonScripts(html, /\btype\s*=\s*["']application\/ld\+json["']/i).flatMap(jsonLdNodes);
  const products=nodes.map(object).filter(node=>node&&typeMatches(node['@type'],'Product')&&productIdMatches(node.sku,id)&&typeof node['@id']==='string'&&node['@id'].endsWith('#product')&&canonicalVariants.has(node['@id'].slice(0,-8)));
  // Multiple competing product records are ambiguous and not importable.
  const product=products.length===1?products[0]:null;
  const name=safeText(product?.name);
  if(!product||!name||typeof product['@id']!=='string')return null;
  const sourceUrl=product['@id'].slice(0,-8);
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

export type TripcomRedirectKind = 'same_product_path_variant'|'same_product_parameters'|'same_product_loop'|'official_alternate_product'|'official_host_unverified'|'provider_access_page'|'other_provider_page'|'external_destination'|'missing_or_invalid';
/** Classify without returning tokens, raw URLs or headers. The published WWW
 * x-default variant is a legitimate alternate only when Location itself is
 * the exact same-product HTTPS path, with no credentials/query/fragment.
 * Bare trip.com is diagnostic-only; there is no exact-product alternate
 * evidence for it. Never follow login, challenges, tracking, or other pages. */
export function classifyTripcomRedirect(sourceUrl:string,requestPath:string,location:unknown,requestHost:AllowedFetchHost=HOST):{kind:TripcomRedirectKind;safePath?:string;safeHost?:AllowedFetchHost}{
  const source=canonicalTripcomUrl(sourceUrl);
  if(!source||!isAllowedFetchHost(requestHost)||typeof location!=='string'||location.length>2048||/[\x00-\x20\x7f\\]/.test(location))return {kind:'missing_or_invalid'};
  try{
    const target=new URL(location,'https://'+requestHost+requestPath);
    const host=target.hostname;
    if(target.protocol!=='https:'||(!isAllowedFetchHost(host)&&host!==BARE_HOST)||target.username||target.password||target.port)return {kind:'external_destination'};
    const canonicalPath=new URL(source).pathname;
    if(target.pathname===canonicalPath||target.pathname===canonicalPath+'/'){
      if(target.search||target.hash||/[?#]/.test(location))return {kind:'same_product_parameters'};
      // Compare raw spelling as well as URL parser output. No dot segments,
      // alternate ports, encoded separators, scheme-relative or normalized paths.
      const literalAbsolute=location==='https://'+host+target.pathname;
      const literalRelative=host===requestHost&&location===target.pathname;
      if(!literalAbsolute&&!literalRelative)return {kind:'missing_or_invalid'};
      if(host===BARE_HOST)return {kind:'official_host_unverified'};
      if(host===requestHost){
        if(target.pathname===requestPath)return {kind:'same_product_loop'};
        return {kind:'same_product_path_variant',safePath:target.pathname};
      }
      if(requestHost===HOST&&host===ALTERNATE_HOST&&literalAbsolute)return {kind:'official_alternate_product',safePath:target.pathname,safeHost:ALTERNATE_HOST};
      return {kind:'same_product_loop'};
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
type TripcomFetchOutcome = { ok: true; html: string; responseUrl:string } | TripcomFailure;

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
export function createPinnedTripcomLookup(pinned: string,host:AllowedFetchHost=HOST): LookupFunction {
  return (hostname, options, callback) => {
    if (!isAllowedFetchHost(host) || hostname !== host || !isPublicTripcomAddress(pinned)) {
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
  // One global timeout and one redirect budget. Resolve and validate all A
  // records once per exact permitted host, and pin each request to the validated
  // address. Hostname and certificate verification stay enabled on both hosts.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const pinnedAddresses=new Map<AllowedFetchHost,string>();
  const resolveHost=async(host:AllowedFetchHost):Promise<string|TripcomFailure>=>{
    if(!isAllowedFetchHost(host))return failure('dns_rejected');
    const cached=pinnedAddresses.get(host);if(cached)return cached;
    let addresses;
    let abort: (()=>void)|undefined;
    try{
      if(controller.signal.aborted)return failure('timeout');
      addresses=await Promise.race([
        lookup(host,{family:4,all:true}),
        new Promise<never>((_,reject)=>{abort=()=>reject(new Error('timeout'));controller.signal.addEventListener('abort',abort,{once:true});}),
      ]);
    }catch(error){return networkFailure('dns_failed',error,controller.signal.aborted);}
    finally{if(abort)controller.signal.removeEventListener('abort',abort);}
    if(controller.signal.aborted)return failure('timeout');
    if(!addresses.length||addresses.some(result=>result.family!==4||!isPublicTripcomAddress(result.address)))return failure('dns_rejected');
    pinnedAddresses.set(host,addresses[0].address);
    return addresses[0].address;
  };
  const fetchPath=async(host:AllowedFetchHost,path:string,allowNormalization:boolean):Promise<TripcomFetchOutcome>=>{
    const id=sourceUrl.slice(sourceUrl.lastIndexOf('/')+1);
    const requestedUrl='https://'+host+path;
    if(!sameProductResponseUrl(requestedUrl,id))return failure('invalid_url');
    const pinned=await resolveHost(host);if(typeof pinned!=='string')return pinned;
    if(controller.signal.aborted)return failure('timeout');
    return new Promise<TripcomFetchOutcome>((resolve)=>{
      const connectionOptions:RequestOptions&{autoSelectFamily:boolean}={
        protocol:'https:',hostname:host,servername:host,family:4,autoSelectFamily:false,port:443,
        path,method:'GET',agent:false,signal:controller.signal,rejectUnauthorized:true,
        lookup:createPinnedTripcomLookup(pinned,host),
        headers:{'User-Agent':'RoamTravelLinkImport/1.0','Accept':'text/html','Accept-Encoding':'identity','Accept-Language':'en-US,en;q=0.9'},
      };
      const req=request(connectionOptions,res=>{
        const rejected=classifyTripcomResponse(res.statusCode,res.headers);
        if(rejected){
          if(rejected.code==='provider_redirect'){
            const redirect=classifyTripcomRedirect(sourceUrl,path,res.headers.location,host);
            // Only status codes whose ordinary semantics allow redirecting a
            // GET, and only the classifier's literal same-product destinations.
            if(allowNormalization&&[301,302,303,307,308].includes(res.statusCode??0)&&redirect.safePath){
              resolve(fetchPath(redirect.safeHost??host,redirect.safePath,false));res.destroy();return;
            }
            resolve({...rejected,redirectKind:redirect.kind});
          }else resolve(rejected);
          res.destroy();return;
        }
        let total=0;const chunks:Buffer[]=[];
        res.on('data',(chunk:Buffer)=>{
          total+=chunk.length;
          if(total>MAX_BYTES){resolve(failure('response_too_large'));res.destroy();req.destroy();return;}
          chunks.push(chunk);
        });
        res.once('end',()=>resolve({ok:true,html:Buffer.concat(chunks).toString('utf8'),responseUrl:requestedUrl}));
        res.once('error',error=>resolve(networkFailure('network_failed',error,controller.signal.aborted)));
        res.once('aborted',()=>resolve(failure(controller.signal.aborted?'timeout':'network_failed')));
      });
      req.once('error',error=>resolve(networkFailure('network_failed',error,controller.signal.aborted)));
      req.end();
    });
  };
  try{return await fetchPath(HOST,new URL(sourceUrl).pathname,true);}
  catch(error){return networkFailure('network_failed',error,controller.signal.aborted);}
  finally{clearTimeout(timer);}
}

/** Detailed outcome keeps the fallback diagnosable without private data. */
export async function importTripcomActivityDetailed(raw: string): Promise<TripcomImportOutcome> {
  const sourceUrl = canonicalTripcomUrl(raw);
  if (!sourceUrl) return failure('invalid_url');
  const response = await fetchPublicProduct(sourceUrl);
  if (!response.ok) return response;
  const imported = parseTripcomActivity(response.html, sourceUrl,response.responseUrl);
  return imported ? { ok: true, imported } : failure('metadata_missing');
}

/** Backward-compatible helper for consumers that only need result or fallback. */
export async function importTripcomActivity(raw: string): Promise<TripcomImportResult | null> {
  const outcome = await importTripcomActivityDetailed(raw);
  return outcome.ok ? outcome.imported : null;
}
