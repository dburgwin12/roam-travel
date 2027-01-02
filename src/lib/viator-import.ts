/**
 * Viator Basic Affiliate API adapter, intentionally not exposed to the app
 * until Roam has an approved partner account and confirms content-use terms.
 * See https://docs.viator.com/partner-api/technical/
 * No customer URLs are fetched, no booking endpoints, no scraping.
 */

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : undefined;
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const text = (value: unknown, max = 200): string | undefined => {
  if (typeof value !== 'string' || /[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value)) return;
  const cleaned = value.trim().replace(/\s+/g, ' ');
  return cleaned && cleaned.length <= max ? cleaned : undefined;
};
const positiveMinutes = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 60 * 24 * 365 ? value : undefined;
const productCodePattern = /^[0-9]{1,12}[A-Za-z0-9]{0,36}$/;
const productPath = /^\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?tours\/[^/%?#]+\/[^/%?#]+\/d([1-9][0-9]{0,11})-([0-9]{1,12}[A-Za-z0-9]{0,36})\/?$/;

export type ViatorIdentity = { productCode: string; destinationId: string; sourceUrl: string };
export function identifyViatorProduct(raw: unknown): ViatorIdentity | null {
  if (typeof raw !== 'string' || raw.length > 2048 || /[\x00-\x20\x7f\\]/.test(raw)) return null;
  const literal = /^https:\/\/(?:www\.)?viator\.com(\/[^?#]*)(?:[?#].*)?$/.exec(raw);
  if (!literal || /(?:^|\/)\.{1,2}(?:\/|$)/.test(literal[1])) return null;
  const path = productPath.exec(literal[1]);
  if (!path) return null;
  return { destinationId: path[1], productCode: path[2], sourceUrl: 'https://www.viator.com' + literal[1].replace(/\/$/, '') };
}
function durationLabel(value: unknown): string | undefined {
  const d = record(value);
  const fixed = positiveMinutes(d?.fixedDurationInMinutes);
  const min = positiveMinutes(d?.variableDurationFromMinutes);
  const max = positiveMinutes(d?.variableDurationToMinutes);
  const format = (n: number) => [n >= 60 ? Math.floor(n / 60) + ' hr' : '', n % 60 ? n % 60 + ' min' : ''].filter(Boolean).join(' ');
  if (fixed && !min && !max) return format(fixed);
  if (!fixed && min && max && min <= max) return min === max ? format(min) : format(min) + ' – ' + format(max);
  return undefined;
}

export type ViatorDetails = {
  name: string;
  location?: string;
  duration?: string;
  price?: number;
  currency?: string;
  priceBasis?: 'per_person' | 'total' | 'unspecified';
  priceQualifier?: 'from';
};
export type ViatorImported = {
  source: 'Viator';
  sourceUrl: string;
  affiliateUrl: string;
  productCode: string;
  details: ViatorDetails;
  // A candidate from the officially licensed API, not a downloaded/stored photo.
  coverCandidate?: { url: string; width: number; height: number };
};

export function resolveViatorDestination(product: RecordValue, taxonomy: unknown): string | undefined {
  const primary = list(product.destinations).map(record).filter(d => d?.primary === true);
  if (primary.length !== 1 || typeof primary[0]?.ref !== 'string') return;
  const destinations = list(record(taxonomy)?.destinations).map(record);
  const matches = destinations.filter(d => typeof d?.destinationId === 'number' && String(d.destinationId) === primary[0]?.ref);
  if (matches.length !== 1) return;
  const name = text(matches[0]?.name, 150);
  if (!name) return;
  // Walk only exact parent IDs and stop at a country. Do not confuse a
  // meeting point or itinerary stop with the product's primary destination.
  let current=matches[0]; const visited=new Set<number>();
  for (let i=0; i<8 && current; i++) {
    if (current.type==='COUNTRY') {
      const country=text(current.name,100);
      return country && country!==name ? name+', '+country : name;
    }
    const parent=current.parentDestinationId;
    if (typeof parent!=='number' || visited.has(parent)) break;
    visited.add(parent);
    const candidate=destinations.filter(d=>d?.destinationId===parent);
    if(candidate.length!==1) break;
    current=candidate[0];
  }
  return name;
}

function coverCandidate(value: unknown): ViatorImported['coverCandidate'] {
  const covers = list(value).map(record).filter(i => i?.isCover === true);
  if (covers.length !== 1) return;
  const candidates = list(covers[0]?.variants).map(record).flatMap(v => {
    if(typeof v?.url!=='string' || typeof v.width!=='number' || typeof v.height!=='number' ||
       !Number.isInteger(v.width) || !Number.isInteger(v.height) || v.width<300 || v.height<200 || v.width>3000 || v.height>3000) return [];
    try {
      const url=new URL(v.url);
      if(url.protocol!=='https:' || !['hare-media-cdn.tripadvisor.com','media-cdn.tripadvisor.com'].includes(url.hostname) || url.username || url.password || url.port ||
         !/^\/media\/attractions-splice-[a-z0-9-]+\/[a-z0-9/._-]+\.(?:jpg|jpeg|png)$/i.test(url.pathname) || url.search || url.hash) return [];
      return [{url:url.toString(),width:v.width,height:v.height}];
    } catch {return [];}
  });
  return candidates.sort((a,b)=>Math.abs(a.width-800)-Math.abs(b.width-800))[0];
}

/** Both the exact product code and the full returned official partner URL must
 * match. Never take the first suggested product or a user-supplied slug. */
export function parseViatorProduct(identity: ViatorIdentity, data: unknown, schedule?: unknown, taxonomy?: unknown): ViatorImported | null {
  const product=record(data);
  if(product?.status!=='ACTIVE' || product.productCode!==identity.productCode) return null;
  const name=text(product.title);
  const affiliate=product.productUrl;
  const matched=identifyViatorProduct(affiliate);
  if(!name || typeof affiliate!=='string' || !matched || matched.productCode!==identity.productCode) return null;
  const details: ViatorDetails={name};
  const duration=durationLabel(record(product.itinerary)?.duration);
  if(duration) details.duration=duration;
  const location=resolveViatorDestination(product,taxonomy);
  if(location) details.location=location;

  const availability=record(schedule);
  // Use only the provider's explicit retail starting price, never net price,
  // an infant rate, a random itinerary item or a stale URL parameter.
  const price=record(availability?.summary)?.fromPrice;
  const currency=availability?.currency;
  if(availability?.productCode===identity.productCode && list(availability.bookableItems).length>0 &&
     typeof price==='number' && Number.isFinite(price) && price>0 && price<=1_000_000 &&
     typeof currency==='string' && /^[A-Z]{3}$/.test(currency)) {
    details.price=price; details.currency=currency; details.priceQualifier='from';
    const basis=record(product.pricingInfo)?.type;
    details.priceBasis=basis==='PER_PERSON'?'per_person':'unspecified';
    // Unit prices can be per vehicle, per group, or another unit; never label
    // as a whole-group total without a verified explicit basis.
  }
  const image=coverCandidate(product.images);
  return {source:'Viator', sourceUrl:identity.sourceUrl, affiliateUrl:affiliate, productCode:identity.productCode, details, ...(image?{coverCandidate:image}:{})};
}

type ApiFailureCode = 'not_configured'|'invalid_url'|'denied'|'rate_limited'|'unavailable'|'invalid_response';
export type ViatorOutcome = {ok:true;imported:ViatorImported}|{ok:false;code:ApiFailureCode};

async function boundedJson(response: Response, maxBytes: number): Promise<unknown> {
  if (!/^application\/json\b/i.test(response.headers.get('content-type') ?? '') || !response.body ||
      Number(response.headers.get('content-length') || 0)>maxBytes) throw new Error('invalid');
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let bytes=0; let output='';
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) return JSON.parse(output+decoder.decode());
      bytes+=value.byteLength;
      if(bytes>maxBytes) {await reader.cancel();throw new Error('invalid');}
      output+=decoder.decode(value,{stream:true});
    }
  } finally {reader.releaseLock();}
}

/** Fixed official API only. One user-selected product per action. No redirects,
 * private booking details, logging of responses, or client-readable API key.
 * A caller supplies the maintained destination mapping and must enforce auth
 * and rate limits before enabling this adapter. */
export async function importViatorActivity(raw: unknown, options: {apiKey?:string;taxonomy?:unknown;fetcher?:typeof fetch}): Promise<ViatorOutcome> {
  const identity=identifyViatorProduct(raw);
  if(!identity || !productCodePattern.test(identity.productCode)) return {ok:false,code:'invalid_url'};
  if(!options.apiKey?.trim()) return {ok:false,code:'not_configured'};
  const fetcher=options.fetcher??fetch;
  const signal=AbortSignal.timeout(7000);
  const headers={'exp-api-key':options.apiKey,'Accept-Language':'en-US','Accept':'application/json;version=2.0'};
  const get=async(path:string):Promise<{data?:unknown;code?:ApiFailureCode}>=>{
    try {
      const response=await fetcher('https://api.viator.com/partner/'+path,{method:'GET',headers,redirect:'error',cache:'no-store',signal});
      if(response.status===401 || response.status===403) return {code:'denied'};
      if(response.status===429) return {code:'rate_limited'};
      if(!response.ok) return {code:'unavailable'};
      return {data:await boundedJson(response,2_000_000)};
    } catch {return {code:'unavailable'};}
  };
  const fetched=await get('products/'+identity.productCode);
  if(fetched.code) return {ok:false,code:fetched.code};
  const initial=parseViatorProduct(identity,fetched.data,undefined,options.taxonomy);
  if(!initial) return {ok:false,code:'invalid_response'};
  const schedule=await get('availability/schedules/'+identity.productCode);
  // Product facts remain useful if the pricing endpoint is unavailable.
  const imported=parseViatorProduct(identity,fetched.data,schedule.data,options.taxonomy);
  return imported?{ok:true,imported}:{ok:false,code:'invalid_response'};
}
