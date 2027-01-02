/**
 * Local-only parsing for travel links and user-pasted booking details.
 *
 * Classification is for a link preview form, not authorization to fetch a URL.
 * Never send Airbnb reservation URLs (or raw confirmation text) to an importer,
 * logs, analytics, or trip storage; keep only the fields the traveler reviews.
 */
import type { AccommodationType } from '@/types/accommodations';

export type TravelUrlKind = 'airbnb-listing' | 'airbnb-reservation' | 'public' | 'invalid';

export interface TravelUrlClassification {
  kind: TravelUrlKind;
  url?: string;
}

export interface TravelParseContext {
  kind?: 'stay' | 'activity';
  accommodationType?: AccommodationType;
  tripStartDate?: string | null;
  tripEndDate?: string | null;
  year?: number;
  expectedCurrency?: string;
}

export interface TravelDetails {
  name?: string;
  accommodationType?: AccommodationType;
  roomCount?: number;
  city?: string;
  location?: string;
  price?: number;
  currency?: string;
  currencyNeedsReview?: true;
  priceIsFrom?: true;
  bedrooms?: number;
  bathrooms?: number;
  guests?: number;
  guestCapacityAtLeast?: true;
  bookedGuests?: number;
  beds?: number;
  checkIn?: string;
  checkOut?: string;
  checkInTime?: string;
  checkOutTime?: string;
  duration?: string;
  description?: string;
}

// Use an exact allowlist; never trust a substring match or arbitrary country suffix.
const AIRBNB_DOMAINS = new Set([
  'airbnb.com', 'airbnb.ca', 'airbnb.co.uk', 'airbnb.com.au', 'airbnb.co.nz',
  'airbnb.fr', 'airbnb.de', 'airbnb.es', 'airbnb.it', 'airbnb.pt', 'airbnb.nl',
  'airbnb.ie', 'airbnb.at', 'airbnb.ch', 'airbnb.be', 'airbnb.dk', 'airbnb.no',
  'airbnb.se', 'airbnb.fi', 'airbnb.pl', 'airbnb.com.mx', 'airbnb.mx',
  'airbnb.com.br', 'airbnb.co.in', 'airbnb.jp', 'airbnb.co.kr', 'airbnb.com.sg',
]);

/** Returns a canonical, shareable listing URL; never returns a reservation URL. */
export function classifyTravelUrl(raw: string): TravelUrlClassification {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\x00-\x20\x7f\\]/.test(trimmed)) {
    return { kind: 'invalid' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { kind: 'invalid' };
  }
  if (
    parsed.protocol !== 'https:' || parsed.username || parsed.password ||
    parsed.port || parsed.hostname.endsWith('.')
  ) return { kind: 'invalid' };

  const hostname = parsed.hostname.toLowerCase();
  const root = hostname.replace(/^www\./, '');
  let path: string;
  try {
    path = decodeURIComponent(parsed.pathname);
  } catch {
    return { kind: 'invalid' };
  }
  // Encoded slashes and traversal-like paths can conceal credentials or routing.
  if (/[\x00-\x1f\x7f\\]/.test(path) || /%(?:2f|5c|00)/i.test(parsed.pathname)) {
    return { kind: 'invalid' };
  }

  if (AIRBNB_DOMAINS.has(root)) {
    const listing = /^\/rooms\/(\d{1,25})\/?$/.exec(path);
    if (listing) {
      return { kind: 'airbnb-listing', url: `https://www.${root}/rooms/${listing[1]}` };
    }
    // Trips, invitation/share and receipt URLs can contain bearer-like secrets.
    if (/^\/(?:trips?|reservations?|bookings?|book|receipt|receipts|invite|invitation|share|slink|trip[-_]details|reservation[-_]details|booking[-_]details|guest|guests|itinerary|itineraries|confirmation|confirmations|account)(?:\/|$)/i.test(path)) {
      return { kind: 'airbnb-reservation' };
    }
    // Other Airbnb pages aren't supported public-import targets, including experiences.
    return { kind: 'invalid' };
  }

  // These short Airbnb share links may resolve to private invitation pages.
  if (root === 'abnb.me' || root === 'airbnb.app.link') return { kind: 'airbnb-reservation' };
  if (/airbnb|abnb\.me/i.test(hostname)) return { kind: 'invalid' };

  // Public-looking DNS names only. URL validation is not an SSRF defense;
  // DNS may resolve a public-looking name to an internal address.
  if (
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname) ||
    /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid|example)$/.test(hostname) ||
    /(?:^|\.)(?:localhost|localdomain|localtest)(?:\.|$)/.test(hostname)
  ) return { kind: 'invalid' };
  if (/^\/(?:account|login|signin|sign-in|auth|checkout|cart|reservation|confirmation|my-bookings|my-trips|receipt)(?:\/|$)/i.test(path)
    || /\/(?:booking[-_]?confirmation|reservation[-_]?details|access[-_]?token|invite[-_]?token|secret|reset[-_]?password)(?:\/|$)/i.test(path)) {
    return { kind: 'invalid' };
  }

  // Don't persist arbitrary search parameters/fragments. They can contain email,
  // tracking cookies, checkout tokens or reservation codes.
  parsed.search = '';
  parsed.hash = '';
  return { kind: 'public', url: parsed.toString() };
}

/** Stay-specific link validation. No hotel, booking or Airbnb URL is fetched by
 * Roam. Only known public property paths, or a manually entered independent
 * hotel's HTTPS homepage, can be shared. Private reservation URLs and codes
 * are never returned. */
export type AccommodationLinkKind='airbnb-listing'|'hotel-listing'|'website'|'private-reservation'|'invalid';
export interface AccommodationLink {kind:AccommodationLinkKind;url?:string}
const HOTEL_LINK_PATTERNS:ReadonlyArray<{hosts:readonly string[];path:RegExp}>=[
  {hosts:['booking.com','www.booking.com'],path:/^\/hotel\/[a-z]{2}\/[a-z0-9][a-z0-9._-]{0,180}\.html$/i},
  {hosts:['marriott.com','www.marriott.com'],path:/^\/[a-z]{2}(?:-[a-z]{2})?\/hotels\/[a-z0-9][a-z0-9-]{2,180}\/overview\/?$/i},
  {hosts:['hilton.com','www.hilton.com'],path:/^\/[a-z]{2}(?:-[a-z]{2})?\/hotels\/[a-z0-9][a-z0-9-]{2,180}\/?$/i},
  {hosts:['hyatt.com','www.hyatt.com'],path:/^\/[a-z]{2}(?:-[a-z]{2})?\/hotel\/[a-z0-9-]{2,60}\/[a-z0-9][a-z0-9-]{2,180}\/[a-z0-9-]{2,20}\/?$/i},
  {hosts:['ihg.com','www.ihg.com'],path:/^\/[a-z0-9-]{2,60}\/hotels\/[a-z]{2}\/[a-z]{2}\/[a-z0-9-]{2,100}\/[a-z0-9-]{2,20}\/hoteldetail\/?$/i},
  {hosts:['expedia.com','www.expedia.com','hotels.com','www.hotels.com'],path:/^\/[a-z0-9][a-z0-9.-]{1,200}\.h[0-9]{1,20}\.hotel-information\/?$/i},
  {hosts:['hotels.com','www.hotels.com'],path:/^\/ho[0-9]{1,20}(?:\/[a-z0-9][a-z0-9-]{1,180})?\/?$/i},
  {hosts:['www.trip.com','us.trip.com','trip.com'],path:/^\/hotels\/[a-z0-9-]{2,100}-hotel-detail-[0-9]{1,20}(?:\/[a-z0-9][a-z0-9-]{1,180})?\/?$/i},
  {hosts:['agoda.com','www.agoda.com'],path:/^\/[a-z0-9][a-z0-9-]{1,180}\/hotel\/[a-z0-9][a-z0-9-]{1,180}\.html$/i},
];
const PRIVATE_STAY_PATH=/(?:^|\/)(?:bookings?|reservation(?:s|[-_]?details|[-_]?confirmation)?|confirmations?|confirm[-_]?booking|booking[-_]?details|booking[-_]?confirmation|my[-_]?bookings|my[-_]?trips|manage[-_]?(?:booking|reservation)|itinerar(?:y|ies)|receipts?|account|login|signin|sign-in|checkout|voucher|access[-_]?token|secret|invite[-_]?token)(?:[/._-]|$)/i;
const PRIVATE_STAY_PARAMETER=/(?:token|secret|password|auth|session|email|phone|reservation|confirmation|signature|credential|itinerary|(?:^|[_-])pin(?:$|[_-])|(?:^|[_-])(?:booking|access|invite)[_-]?(?:id|code|key|number)(?:$|[_-]))/i;
export function classifyAccommodationUrl(raw:string|null|undefined,allowIndependentHomepage=true):AccommodationLink {
  if(!raw?.trim())return {kind:'invalid'};
  const clean=raw.trim();
  const generic=classifyTravelUrl(clean);
  if(generic.kind==='airbnb-listing')return {kind:'airbnb-listing',url:generic.url};
  if(generic.kind==='airbnb-reservation')return {kind:'private-reservation'};
  if(clean.length>2048||/[\x00-\x20\x7f\\]/.test(clean))return {kind:'invalid'};
  try{
    const url=new URL(clean);
    if(url.protocol!=='https:'||url.username||url.password||url.port||url.hostname.endsWith('.')||
       !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(url.hostname)||
       /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid|example)$/i.test(url.hostname)||
       /(?:^|\.)(?:localhost|localdomain|localtest)(?:\.|$)/i.test(url.hostname))return {kind:'invalid'};
    const decoded=decodeURIComponent(url.pathname);
    if(PRIVATE_STAY_PATH.test(decoded)||[...url.searchParams.keys()].some(key=>PRIVATE_STAY_PARAMETER.test(key))||PRIVATE_STAY_PARAMETER.test(url.hash))return {kind:'private-reservation'};
    // Public listings require a literal known path, not a normalized traversal,
    // percent-encoded path or URL containing credentials/tracking parameters.
    if(generic.kind!=='public'||!generic.url||url.pathname.includes('%')||
      /(?:^|\/)\.{1,2}(?:\/|$)/.test(clean.split(/[?#]/)[0]))return {kind:'invalid'};
    if(HOTEL_LINK_PATTERNS.some(pattern=>pattern.hosts.includes(url.hostname)&&pattern.path.test(url.pathname)))return {kind:'hotel-listing',url:generic.url};
    const knownVendor=HOTEL_LINK_PATTERNS.some(pattern=>pattern.hosts.includes(url.hostname))||/airbnb|abnb\.me/i.test(url.hostname)||/(?:^|\.)(?:booking|marriott|hilton|hyatt|ihg|expedia|hotels|trip|agoda)\.com$/i.test(url.hostname);
    const privateHost=/^(?:secure|account|auth|login|bookings?|reservations?|confirmation|checkout|admin|private)\./i.test(url.hostname);
    if(allowIndependentHomepage&&!knownVendor&&!privateHost&&url.pathname==='/'&&!url.search&&!url.hash&&!/[?#]/.test(clean))return {kind:'website',url:url.origin+'/'};
    return {kind:'invalid'};
  }catch{return {kind:'invalid'};}
}
export function safeAccommodationListingUrl(raw:string|null|undefined,type:AccommodationType):string|null {
  const link=classifyAccommodationUrl(raw);
  if(type==='airbnb')return link.kind==='airbnb-listing'?link.url??null:null;
  if(type==='hotel'||type==='other')return link.kind==='hotel-listing'||link.kind==='website'?link.url??null:null;
  return null;
}

/** Public menu pages/PDFs are explicitly shared by the traveler. Never fetch
 * them server-side. Preserve ordinary menu IDs and language/anchor options,
 * but reject credential-like parameters and remove common marketing trackers. */
export function safeRestaurantMenuUrl(value:string|null|undefined):string|null{
  if(!value?.trim())return null;
  const link=classifyTravelUrl(value);
  if(link.kind!=='public'||!link.url)return null;
  const original=new URL(value.trim());
  for(const key of [...original.searchParams.keys()]){
    if(/token|secret|password|auth|session|email|phone|booking|reservation|confirm|signature|credential|(?:^|[_-])key(?:$|[_-])/i.test(key))return null;
    if(/^utm_|^(?:fbclid|gclid|msclkid)$/i.test(key))original.searchParams.delete(key);
  }
  if(/token|secret|password|auth|session|booking|reservation|signature/i.test(original.hash))return null;
  const result=original.toString();
  return result.length<=2048&&!result.includes('@')?result:null;
}

type Label = keyof TravelDetails | 'totalPrice' | 'gettingThere' | 'fromPrice' | 'ignore';
const LABELS: Record<string, Label> = {
  'name': 'name', 'title': 'name', 'property': 'name', 'property name': 'name',
  'property title': 'name', 'listing': 'name', 'listing name': 'name',
  'listing title': 'name', 'accommodation': 'name', 'accommodation name': 'name',
  'activity': 'name', 'activity name': 'name', 'tour': 'name', 'tour name': 'name',
  'experience': 'name', 'experience name': 'name',
  'location': 'location', 'destination': 'location', 'city': 'location',
  'address': 'location', 'property address': 'location', 'meeting point': 'location',
  'bedrooms': 'bedrooms', 'bedroom count': 'bedrooms', 'number of bedrooms': 'bedrooms',
  'bathrooms': 'bathrooms', 'bathroom count': 'bathrooms', 'number of bathrooms': 'bathrooms',
  'baths': 'bathrooms', 'beds': 'beds', 'bed count': 'beds', 'number of beds': 'beds',
  'guests': 'guests', 'guest count': 'guests', 'number of guests': 'guests',
  'guest capacity': 'guests', 'capacity': 'guests', 'max guests': 'guests',
  'booked guests': 'bookedGuests', 'travelers': 'bookedGuests',
  "who's coming": 'bookedGuests', 'getting there': 'gettingThere',
  'check-in': 'checkIn', 'check in': 'checkIn', 'checkin': 'checkIn',
  'check-in date': 'checkIn', 'check in date': 'checkIn',
  'check-out': 'checkOut', 'check out': 'checkOut', 'checkout': 'checkOut',
  'check-out date': 'checkOut', 'check out date': 'checkOut', 'checkout date': 'checkOut',
  'check-in time': 'checkInTime', 'check in time': 'checkInTime',
  'check-out time': 'checkOutTime', 'check out time': 'checkOutTime', 'checkout time': 'checkOutTime',
  'price': 'price', 'estimated price': 'price', 'cost': 'price', 'estimated cost': 'price',
  'price per person': 'price', 'price per adult': 'price', 'cost per person': 'price',
  'price per guest': 'price', 'per person price': 'price', 'from': 'fromPrice',
  'total': 'totalPrice', 'total price': 'totalPrice', 'total cost': 'totalPrice',
  'total amount': 'totalPrice', 'booking total': 'totalPrice', 'grand total': 'totalPrice',
  'currency': 'currency', 'price currency': 'currency', 'booking currency': 'currency',
  'duration': 'duration', 'tour duration': 'duration', 'activity duration': 'duration',
  'description': 'description', 'activity description': 'description', 'property description': 'description',
  'guest name': 'ignore', 'traveler name': 'ignore', 'booked by': 'ignore', 'email': 'ignore',
  'phone': 'ignore', 'confirmation code': 'ignore', 'reservation code': 'ignore',
  'reservation number': 'ignore', 'booking reference': 'ignore', 'door code': 'ignore',
  'access code': 'ignore', 'password': 'ignore', 'check-in instructions': 'ignore',
  'check in instructions': 'ignore', 'notes': 'ignore', 'price per night': 'ignore',
  'nightly rate': 'ignore', 'amount paid': 'ignore', 'balance due': 'ignore',
  'subtotal': 'ignore', 'taxes': 'ignore', 'fees': 'ignore',
  'payment info': 'ignore', 'payment details': 'ignore', 'manage payment': 'ignore',
  'reservation details': 'ignore', 'copy address': 'ignore', 'get directions': 'ignore',
  'booking details': 'ignore', 'per person': 'ignore', 'per adult': 'ignore', 'per guest': 'ignore',
  'show more': 'ignore', 'show all photos': 'ignore', 'about this place': 'ignore',
  'contact host': 'ignore', 'your trip': 'ignore', 'see reservation': 'ignore',
  'reserve': 'ignore', 'book now': 'ignore', 'check availability': 'ignore', 'your stay': 'ignore',
};
const CURRENCY_CODES = new Set([
  'USD','EUR','GBP','CAD','AUD','NZD','COP','MXN','BRL','ARS','CLP','PEN','JPY','KRW',
  'CNY','TWD','HKD','SGD','INR','CHF','SEK','NOK','DKK','PLN','CZK','HUF','TRY','AED',
  'SAR','ILS','ZAR','THB','VND','IDR','MYR','PHP','ISK','EGP','MAD','CRC','DOP','BBD',
]);
const CURRENCY_SYMBOLS: Record<string, string> = {
  'US$':'USD','CA$':'CAD','C$':'CAD','AU$':'AUD','A$':'AUD','NZ$':'NZD',
  'MX$':'MXN','R$':'BRL','€':'EUR','£':'GBP','₹':'INR','₩':'KRW',
};
const SECRET = /https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:password|passcode|door\s*(?:code|pin)|entry\s*(?:code|pin)|access\s*(?:code|token|pin)|confirmation\s*(?:code|number|id|no\.?|#)|booking\s*(?:reference|number|code|confirmation|id|no\.?|#)|reservation\s*(?:code|number|confirmation|id|no\.?|#)|(?:itinerary|trip)\s*(?:number|id|reference|code|no\.?|#)|pin\s*code|lockbox|one[- ]time\s*code|otp|pin\s*[:#-]?\s*\d{3,}|payment\s*card|credit\s*card|api\s*key)\b/i;

function normalizedLabel(raw: string): string {
  return raw.trim().toLowerCase().replace(/[–—]/g, '-').replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
}

function identifyLabel(raw: string): { key?: Label; value?: string; currency?: string } {
  const line = raw.replace(/^\s*[•*]\s*/, '').trim();
  // Native provider and OCR layouts sometimes join "From" and the amount.
  const inlineFrom = /^from\s+((?:[A-Z]{3}\s*|[A-Z]{1,2}\$\s*|[$€£₹₩¥]\s*)?\d.*)$/i.exec(line);
  if (inlineFrom) return { key: 'fromPrice', value: inlineFrom[1] };
  // Support labels on the same line, separated with colon or a spaced dash.
  const match = /^([^:]{1,55}?)(?:\s*:\s*|\s+[–—-]\s+)(.*)$/.exec(line);
  const label = normalizedLabel(match ? match[1] : line);
  const tagged = /^(.*?)\s*\(([a-z]{3})\)$/.exec(label);
  const normalized = tagged ? tagged[1] : label;
  const key = Object.hasOwn(LABELS, normalized) ? LABELS[normalized] : undefined;
  if (!key) return {};
  const currency = tagged && CURRENCY_CODES.has(tagged[2].toUpperCase()) ? tagged[2].toUpperCase() : undefined;
  return { key, value: match?.[2]?.trim(), currency };
}

function safeText(value: string, max: number): string | undefined {
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text || text.length > max || SECRET.test(text) || /<[^>]+>|[\x00-\x1f\x7f\p{Co}]/u.test(text)) return undefined;
  return text;
}

function numericFact(value: string, unit: Label) {
  const tail = unit === 'guests' || unit === 'bookedGuests' ? '(?:guests?|people|persons?|adults?)' :
    unit === 'bedrooms' ? '(?:bedrooms?)' : unit === 'beds' ? '(?:beds?)' : '(?:baths?|bathrooms?)';
  const match = new RegExp('^(\\d{1,3}(?:[.,]\\d)?)\\s*(?:' + tail + ')?$', 'i').exec(value.trim());
  if (!match) return undefined;
  const number = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(number) || number < 0 || number > 100) return undefined;
  if ((unit === 'guests' || unit === 'bookedGuests') && (number < 1 || !Number.isInteger(number))) return undefined;
  if ((unit === 'bedrooms' || unit === 'beds') && !Number.isInteger(number)) return undefined;
  return number;
}

function currencyCode(value: string): string | undefined {
  const upper = value.trim().toUpperCase();
  return CURRENCY_CODES.has(upper) ? upper : CURRENCY_SYMBOLS[upper];
}

function priceNumber(raw: string): number | undefined {
  const value = raw.trim().replace(/[\u00a0\u202f]/g, ' ');
  if (/^\d+(?:\.\d{1,2})?$/.test(value)) return Number(value);
  // Accept standard and European grouped decimal notation only when grouping is clear.
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(value)) return Number(value.replace(/,/g, ''));
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(value)) return Number(value.replace(/\./g, '').replace(',', '.'));
  if (/^\d+,\d{1,2}$/.test(value)) return Number(value.replace(',', '.'));
  if (/^\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?$/.test(value)) return Number(value.replace(/ /g, '').replace(',', '.'));
  return undefined;
}

function parsePrice(value: string, taggedCurrency?: string): { price: number; currency?: string; bareDollar?: true } | undefined {
  // Strip a clearly marked per-person suffix; never turn a nightly rate or a range into a total.
  const raw = value.trim().replace(/\s*(?:\/|per\s+)(?:person|adult|guest)\s*$/i, '').trim();
  const match = /^(?:(US\$|CA\$|AU\$|NZ\$|MX\$|[ACR]\$|[$€£₹₩¥]|[A-Z]{3})\s*)?(\d[\d ,.\u00a0\u202f]*)(?:\s*([A-Z]{3}|€|£))?$/i.exec(raw);
  if (!match) return undefined;
  const price = priceNumber(match[2]);
  if (price === undefined || !Number.isFinite(price) || price < 0 || price > 1_000_000_000) return undefined;
  const candidates = [taggedCurrency, match[1] && currencyCode(match[1]), match[3] && currencyCode(match[3])].filter(Boolean) as string[];
  const currency = new Set(candidates).size === 1 ? candidates[0] : undefined;
  // An explicit, unrecognized prefix/suffix is not an invitation to guess.
  if ((match[1] && !currencyCode(match[1]) && !['$', '¥'].includes(match[1])) || (match[3] && !currencyCode(match[3]))) return undefined;
  if (new Set(candidates).size > 1) return undefined;
  return { price, ...(currency ? { currency } : {}), ...(!currency && match[1] === '$' ? { bareDollar: true as const } : {}) };
}

const MONTHS: Record<string, number> = {
  jan:1,january:1,feb:2,february:2,mar:3,march:3,apr:4,april:4,may:5,jun:6,june:6,
  jul:7,july:7,aug:8,august:8,sep:9,sept:9,september:9,oct:10,october:10,
  nov:11,november:11,dec:12,december:12,
};
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function isoDate(year: number, month: number, day: number): string | undefined {
  if (!Number.isInteger(year) || year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return date.toISOString().slice(0, 10);
}

function explicitContextDate(value?: string | null): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  return match ? isoDate(Number(match[1]), Number(match[2]), Number(match[3])) : undefined;
}

function parseTime(raw: string): string | undefined {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(raw.trim());
  if (!m || (!m[2] && !m[3])) return undefined;
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  const meridian = m[3]?.toLowerCase();
  if (minute > 59 || (meridian ? hour < 1 || hour > 12 : hour > 23)) return undefined;
  if (meridian) hour = hour % 12 + (meridian === 'pm' ? 12 : 0);
  return String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
}

function dateParts(raw: string): { datePart: string; time?: string } {
  const value = raw.trim();
  const time = parseTime(value);
  if (time) return { datePart: '', time };
  const ending = /(?:\s+(?:at\s+)?|T)(\d{1,2}:\d{2}\s*(?:am|pm)?|\d{1,2}\s*(?:am|pm))$/i.exec(value);
  return ending
    ? { datePart: value.slice(0, ending.index).trim(), time: parseTime(ending[1]) }
    : { datePart: value.replace(/T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?$/i, '').trim() };
}

function parseDate(raw: string, context: TravelParseContext): string | undefined {
  let value = dateParts(raw).datePart;
  const weekday = /^(sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)\s*,?\s+/i.exec(value);
  if (weekday) value = value.slice(weekday[0].length);
  const weekdayIndex = weekday ? WEEKDAYS.indexOf(weekday[1].slice(0, 3).toLowerCase()) : -1;
  const checked = (year: number, month: number, day: number) => {
    const date = isoDate(year, month, day);
    return date && (weekdayIndex === -1 || new Date(date + 'T00:00:00Z').getUTCDay() === weekdayIndex) ? date : undefined;
  };
  let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value);
  if (match) return checked(Number(match[1]), Number(match[2]), Number(match[3]));
  const monthFirst = /^([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s+(\d{4}))?$/i.exec(value);
  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})(?:\s*,?\s+(\d{4}))?$/i.exec(value);
  if (monthFirst || dayFirst) {
    const month = MONTHS[(monthFirst ? monthFirst[1] : dayFirst![2]).toLowerCase()] ?? 0;
    const day = Number(monthFirst ? monthFirst[2] : dayFirst![1]);
    const year = monthFirst ? monthFirst[3] : dayFirst![3];
    if (year) return checked(Number(year), month, day);
    // A weekday alone does not identify a year. Only infer from explicit user
    // context. A pair of trip dates must contain the inferred date.
    const start = explicitContextDate(context.tripStartDate);
    const end = explicitContextDate(context.tripEndDate);
    if (start && end && start > end) return undefined;
    const years = new Set<number>();
    if (context.year !== undefined && Number.isInteger(context.year)) years.add(context.year);
    else if (start && end) {
      const a = Number(start.slice(0, 4)), b = Number(end.slice(0, 4));
      if (b - a > 1) return undefined;
      years.add(a); years.add(b);
    } else if (start || end) years.add(Number((start ?? end)!.slice(0, 4)));
    const candidates = [...years].map(y => checked(y, month, day)).filter((date): date is string =>
      Boolean(date && (!start || date >= start) && (!end || date <= end)));
    return unique(candidates);
  }
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (match) {
    const a = Number(match[1]), b = Number(match[2]), year = Number(match[3]);
    if (a > 12 && b <= 12) return checked(year, b, a);
    if (b > 12 && a <= 12) return checked(year, a, b);
  }
  return undefined;
}

function unique<T>(values: T[]): T | undefined {
  return new Set(values).size === 1 ? values[0] : undefined;
}

function nativeAddress(value: string): string | undefined {
  const address = safeText(value, 200);
  if (!address || identifyLabel(address).key || !/\p{L}/u.test(address)) return undefined;
  // An address is identifiable by a number plus address punctuation or a
  // known street/address indicator. Never turn a navigation button into an address.
  if (/^(?:copy|show|get|open|view|directions|map|navigate)\b/i.test(address)) return undefined;
  if (!(/\d/.test(address) && /[,#]|\b(?:street|st\.?|road|rd\.?|avenue|ave\.?|calle|carrera|carretera|avenida|lane|ln\.?|drive|dr\.?|boulevard|blvd\.?)\b/i.test(address))) return undefined;
  return address;
}

function nativeHeading(value: string): string | undefined {
  const title = safeText(value, 180);
  if (!title || identifyLabel(title).key || nativeAddress(title) || parseTime(title) ||
      /^(?:your|show|view|add|manage|copy|get|open|read|see|about|contact|payment|reservation|confirmation|booked|travelers|guests)\b/i.test(title)) return undefined;
  if (!/^[\p{L}\p{N}]/u.test(title) || !/\p{L}/u.test(title) || title.split(/\s+/).length < 2 ||
    /\b(?:details|instructions|password|code|receipt)\b/i.test(title) ||
    /(?:^|\s)[£€$¥]\s*\d|\b\d+(?:\.\d+)?\s*(?:guests?|bedrooms?|beds|baths?)\b/i.test(title)) return undefined;
  return title;
}

type RoomFactKey = 'guests'|'bedrooms'|'bathrooms'|'beds';
type RoomFact = { key: RoomFactKey; number: number; atLeast?: true };
type CapacityDetails = { value: number; atLeast: boolean };

function capacityFact(value: string): RoomFact | undefined {
  const match = /^(\d{1,3})\s*([+＋])?\s*(?:guests?|people|persons?|adults?)?$/i.exec(value.trim());
  if (!match) return undefined;
  const number = numericFact(match[1], 'guests');
  return number === undefined ? undefined : { key:'guests',number,...(match[2]?{atLeast:true as const}:{}) };
}

function roomFact(value: string): RoomFact | undefined {
  const room = /^(\d{1,3}(?:[.,]\d)?)\s*([+＋])?\s*(guests?|bedrooms?|beds?|baths?|bathrooms?)$/i.exec(value.trim());
  if (!room) return undefined;
  const unit = room[3].toLowerCase();
  const key = unit.startsWith('guest') ? 'guests' : unit.startsWith('bedroom') ? 'bedrooms' : /^beds?$/.test(unit) ? 'beds' : 'bathrooms';
  // Only a guest occupancy label can be a lower bound. Do not reinterpret
  // "10+ beds" or "10+ booked travelers" as an exact quantity.
  if (room[2] && key !== 'guests') return undefined;
  const number = numericFact(room[1], key);
  return number === undefined ? undefined : { key, number, ...(room[2]?{atLeast:true as const}:{}) };
}

// Tesseract often reads a centered dot as a spaced hyphen (or loses the
// separator entirely). The only loose case is an entire contiguous sequence of
// known room-fact tokens; arbitrary prose and dates are never mined for facts.
function roomParts(line: string): string[] {
  return line.split(/[·•|]|\s+[-–—]\s+/).map(part=>part.trim()).filter(Boolean);
}

function roomFactsFromPart(part: string): RoomFact[] {
  const exact=roomFact(part);
  if(exact)return [exact];
  const pattern=/\d{1,3}(?:[.,]\d)?\s*[+＋]?\s*(?:guests?|bedrooms?|beds?|bathrooms?|baths?)\b/gi;
  const matches=[...part.matchAll(pattern)];
  if(matches.length<2 || part.replace(pattern,'').trim()!=='')return [];
  const facts=matches.map(match=>roomFact(match[0]));
  return facts.every((fact):fact is RoomFact=>Boolean(fact))?facts:[];
}

function roomFactsFromLine(line: string): RoomFact[] {
  return roomParts(line).flatMap(roomFactsFromPart);
}

const ROOM_KEYS:readonly RoomFactKey[]=['guests','bedrooms','beds','bathrooms'];
function resolveRoomFacts(input: readonly RoomFact[]) {
  const facts:Partial<Record<RoomFactKey,number>>={};
  const conflicts=new Set<RoomFactKey>();
  let guestCapacityAtLeast:false|true=false;
  for(const key of ROOM_KEYS){
    const matches=input.filter(fact=>fact.key===key);
    const value=unique(matches.map(fact=>fact.number));
    if(value!==undefined){
      facts[key]=value;
      // Same amount with/without a visible "+" can result from OCR dropping
      // the qualifier. Prefer the lower bound rather than invent exact max.
      if(key==='guests'&&matches.some(fact=>fact.atLeast))guestCapacityAtLeast=true;
    }else if(matches.length)conflicts.add(key);
  }
  return {facts,conflicts,guestCapacityAtLeast};
}

const LISTING_HEADING=/^(?:(?:entire|private|shared)\s+)?(?:villa|home|house|apartment|condo|rental unit|cabin|cottage|room|guesthouse|hotel|townhouse|loft|bungalow|serviced apartment|guest suite)\s+in\s+(.+)$/i;
const LISTING_BADGE=/^(?:[★☆*]\s*)?(?:new|guest favorite|superhost)$/i;
const PROPERTY_WORD=/\b(?:casa|villa|hotel|boutique|house|home|resort|apartment|condo|suite|lodge|cabin|retreat|cottage)\b/i;

type NativeListing = ReturnType<typeof resolveRoomFacts> & { name?:string; location?:string };
/** Recognize visible property-card/header facts rather than a booking guest
 * selector. Identical repeated/overlapping OCR headers coalesce. Conflicting
 * readings stay blank rather than letting a later line silently win. */
function nativeListingHeader(lines: string[]):NativeListing|undefined {
  const candidates:{ specificName?:string; inlineHeading?:string; location:string; facts:RoomFact[] }[]=[];
  let previousHeader=-1;
  for(let index=0;index<lines.length;index++){
    const titleLine=lines[index].replace(/^#{1,3}\s*/,'');
    const parts=roomParts(titleLine);
    const header=LISTING_HEADING.exec(parts[0]??'');
    if(!header)continue;
    const location=safeText(header[1],120);
    if(!location)continue;
    const inline=parts.slice(1).flatMap(roomFactsFromPart);
    const facts=[...inline];
    let skippedBadge=false;
    for(const candidate of lines.slice(index+1,index+8)){
      const normalized=candidate.replace(/^\d{1,2}\.\s+(?:[·•]\s*)?/,'');
      const matches=roomFactsFromLine(normalized);
      if(!matches.length){
        if(!facts.length&&!skippedBadge&&LISTING_BADGE.test(candidate)){skippedBadge=true;continue;}
        break;
      }
      // Stop instead of mining a mixed row containing navigation or prose.
      const segments=roomParts(normalized);
      if(segments.some(segment=>!roomFactsFromPart(segment).length&&!LISTING_BADGE.test(segment)))break;
      facts.push(...matches);
    }
    if(new Set(facts.map(fact=>fact.key)).size<2)continue;

    // A property name immediately before share/save is an established native
    // listing anchor. Do not search across an earlier unrelated listing block.
    const preceding=lines.slice(Math.max(previousHeader+1,index-24,0),index);
    let specificName:string|undefined;
    const share=preceding.findLastIndex(x=>/^share$/i.test(x));
    if(share>0){
      const title=preceding[share-1].replace(/^#+\s*/,'');
      if(!/^(?:share|save|photos|amenities|reviews|location|show all photos|guest favorite|add|select|check|welcome|homes|experiences)$/i.test(title))specificName=safeText(title,180);
    }
    if(!specificName){
      const marked=preceding.filter(x=>/^#\s+/.test(x)).at(-1);
      if(marked)specificName=safeText(marked.replace(/^#\s+/,''),180);
    }
    if(!specificName){
      const nearby=[index>previousHeader+1?lines[index-1]:undefined,inline.length?lines[index+1]:undefined]
        .filter((item):item is string=>Boolean(item)).map(nativeHeading)
        .filter((item):item is string=>Boolean(item&&PROPERTY_WORD.test(item)&&!LISTING_HEADING.test(item)));
      specificName=unique(nearby);
    }
    candidates.push({specificName,inlineHeading:inline.length?parts[0]:undefined,location,facts});
    previousHeader=index;
  }
  if(!candidates.length)return undefined;
  const normalize=(value:string)=>value.toLowerCase().replace(/[,.\s]+/g,' ').trim();
  const names=candidates.map(item=>item.specificName).filter((item):item is string=>Boolean(item));
  const location=[...candidates].sort((a,b)=>normalize(b.location).length-normalize(a.location).length)[0].location;
  const compatibleLocations=candidates.every(item=>normalize(item.location)===normalize(location)||normalize(location).startsWith(normalize(item.location)+' '));
  if(!compatibleLocations||new Set(names.map(normalize)).size>1){
    // Multiple different properties in the same input are not safe to combine.
    return {facts:{},conflicts:new Set(ROOM_KEYS),guestCapacityAtLeast:false};
  }
  const resolved=resolveRoomFacts(candidates.flatMap(item=>item.facts));
  const name=names[0]??unique(candidates.map(item=>item.inlineHeading).filter((item):item is string=>Boolean(item)));
  return {name,location,...resolved};
}

type ParsedPrice = NonNullable<ReturnType<typeof parsePrice>>;

/**
 * Browser-printed Trip.com pages can include a clean document title in a
 * print header, an inline Product ID/breadcrumb, and a multi-column "From"
 * price. Embedded fonts sometimes export private-use glyphs for punctuation.
 * Recover only facts tied to these explicit page-level anchors. Never infer a
 * whole-tour duration from attraction timings or a price from a voucher.
 */
export function activityImportLines(textValue:string):string[]{
  const lines=textValue.slice(0,32_000).split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const front=lines.slice(0,24);
  const headerTitles=lines.flatMap(line=>{
    const cleaned=line.replace(/^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?\s+/i,'');
    const match=/^(.{3,200}?)\s*\|\s*Trip\.com\s*$/i.exec(cleaned);
    const title=match?safeText(match[1],200):undefined;
    return title&&!/[\p{Co}]/u.test(title)?[title]:[];
  });
  const heading=unique(headerTitles);
  // A browser print timestamp or an inline breadcrumb/product marker is
  // strong evidence this is the multi-column PDF layout. Ordinary copied
  // pages with standalone product titles keep their existing parser path.
  const printLayout=front.some(line=>/^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4},?\s+\d{1,2}:\d{2}/.test(line)&&/\|\s*Trip\.com$/i.test(line))||front.some(line=>/^Home\s+[\p{Co}›»>]/u.test(line)&&/\bProduct\s+ID\b/i.test(line));
  if(!printLayout){
    // Printed single excursion brochures sometimes have one clear large
    // uppercase activity title immediately above its "DAY TRIP FROM" subtitle.
    // Require both nearby explicit duration and price labels; the departure
    // city is not necessarily the activity location, so do not infer one.
    const brochureTitles:string[]=[];
    for(let i=1;i<Math.min(lines.length,15);i++){
      if(!/^(?:(?:half|full)[ -])?day trip from\s+[\p{L} .’'\-]{2,80}$/iu.test(lines[i]))continue;
      const candidate=safeText(lines[i-1],160);
      const following=lines.slice(i+1,i+12);
      if(candidate&&candidate===candidate.toLocaleUpperCase('en-US')&&candidate.split(/\s+/).length>=4&&
        !/\b(?:terms and conditions|price list|booking conditions|our excursions)\b/i.test(candidate)&&
        following.some(line=>/^(?:duration)\b/i.test(line))&&following.some(line=>/^(?:price per person|price)\b/i.test(line)))brochureTitles.push(candidate);
    }
    const title=unique(brochureTitles);
    return title?[...lines,'Activity name: '+title]:lines;
  }
  const productMarker=front.findIndex(line=>/\bProduct\s+ID\b/i.test(line));
  const ids=[...front.join('\n').matchAll(/\bProduct\s+ID[\s:\p{Co}]*(\d{1,20})\b/giu)].map(match=>match[1]);
  if(!heading||productMarker<0||!unique(ids))return lines;
  // The browser print header is an independent title anchor. Exclude
  // duplicate headers from local pasted/printed source processing.
  // A standalone navigation label such as 'Tour' is not a name field in a
  // verified printed product page; the repeated browser title is authoritative.
  const normalized=lines.filter(line=>!/^(?:tour|experience|activity|name|title)$/i.test(line));
  normalized.push('Activity name: '+heading);
  const crumb=front.flatMap(line=>{
    const m=/^Home\s+[\p{Co}›»>]+\s+(.{2,120}?)\s+[\p{Co}›»>]+\s+(?:Experiences|Attractions(?:\s*&\s*Activities)?|Things to do)\s+[\p{Co}›»>]+/iu.exec(line);
    const place=m?safeText(m[1],120):undefined;
    return place&&!/\p{Co}/u.test(place)?[place]:[];
  });
  const place=unique(crumb);if(place)normalized.push('Location: '+place);
  // Only the starting price in the product header, not later package/sold-out
  // pricing or inclusions. Currency must be stated or reviewed by the traveler.
  const priceWindow=lines.slice(productMarker+1,productMarker+12);
  const foundPrices: {value:string;perPerson:boolean}[]=[];
  for(let i=0;i<priceWindow.length;i++){
    const match=/\bFrom\s+((?:US\$|CA\$|AU\$|NZ\$|MX\$|[ACR]\$|[$€£₹₩¥]|[A-Z]{3})\s*\d[\d,.\u00a0\u202f]*)\s*(?:per\s+(?:person|adult|guest))?/i.exec(priceWindow[i]);
    if(match){
      const perPerson=/\bper\s+(?:person|adult|guest)\b/i.test(match[0])||priceWindow.slice(i+1,i+4).some(line=>/^per\s+(?:person|adult|guest)\b/i.test(line));
      foundPrices.push({value:match[1].trim(),perPerson});
    }
  }
  const rate=unique(foundPrices.map(item=>item.value));
  const currencies=[...lines.join('\n').matchAll(/\bCurrency\s*[:\p{Co}]\s*([A-Z]{3})\b/giu)].map(match=>match[1].toUpperCase()).filter(code=>CURRENCY_CODES.has(code));
  const code=unique(currencies);
  if(rate&&new Set(currencies).size<=1){
    const parsed=parsePrice(rate,code);
    if(parsed&&parsed.price>0){
      const per=foundPrices.some(item=>item.perPerson);
      const value=(parsed.currency?parsed.currency+' '+parsed.price:rate)+(per?' per person':'');
      normalized.push('From: '+value);
      if(parsed.currency)normalized.push('Currency: '+parsed.currency);
    }
  }
  return normalized;
}

/** Hotel confirmations have different semantics from entire-home listings:
 * rooms booked and booked travelers are not bedrooms or maximum capacity.
 * Read only labeled and strongly anchored confirmation facts, never notes,
 * itinerary/confirmation numbers, payment credentials, or traveler names. */
type HotelKey='name'|'address'|'city'|'checkIn'|'checkOut'|'checkInTime'|'checkOutTime'|'roomCount'|'bookedGuests'|'adults'|'children'|'beds'|'bedrooms'|'bathrooms'|'total'|'currency'|'ignore';
const HOTEL_LABELS:Record<string,HotelKey>={
  'hotel':'name','hotel name':'name','hotel property':'name','property':'name','property name':'name','accommodation':'name','accommodation name':'name','resort name':'name',
  'hotel address':'address','property address':'address','accommodation address':'address','address':'address','hotel location':'address','property location':'address','location':'address',
  'city':'city','hotel city':'city','destination city':'city','property city':'city',
  'check-in':'checkIn','check in':'checkIn','checkin':'checkIn','check-in date':'checkIn','check in date':'checkIn','arrival':'checkIn','arrival date':'checkIn',
  'check-out':'checkOut','check out':'checkOut','checkout':'checkOut','check-out date':'checkOut','check out date':'checkOut','checkout date':'checkOut','departure':'checkOut','departure date':'checkOut',
  'check-in time':'checkInTime','check in time':'checkInTime','arrival time':'checkInTime',
  'check-out time':'checkOutTime','check out time':'checkOutTime','checkout time':'checkOutTime','departure time':'checkOutTime',
  'rooms':'roomCount','room(s)':'roomCount','number of room(s)':'roomCount','number of rooms':'roomCount','room count':'roomCount','rooms booked':'roomCount','rooms reserved':'roomCount','booked rooms':'roomCount','total rooms':'roomCount',
  'guests':'bookedGuests','guest count':'bookedGuests','number of guests':'bookedGuests','booked guests':'bookedGuests','guests booked':'bookedGuests','total guests':'bookedGuests','occupancy booked':'bookedGuests','travelers':'bookedGuests',
  'adults':'adults','number of adults':'adults','children':'children','number of children':'children',
  'beds':'beds','number of beds':'beds','bed count':'beds','bedrooms':'bedrooms','number of bedrooms':'bedrooms','bathrooms':'bathrooms','number of bathrooms':'bathrooms','baths':'bathrooms',
  'total':'total','total price':'total','total cost':'total','total amount':'total','grand total':'total','booking total':'total','reservation total':'total','total stay price':'total','total for stay':'total','total including taxes':'total','total incl. taxes':'total','total including taxes and fees':'total','total incl. taxes and fees':'total','total price including taxes and fees':'total','total price (including taxes and fees)':'total',
  'currency':'currency','price currency':'currency','booking currency':'currency','total currency':'currency',
  'name':'ignore','guest name':'ignore','guest names':'ignore','primary guest':'ignore','lead guest':'ignore','traveler name':'ignore','travelers names':'ignore','booked by':'ignore',
  'guest address':'ignore','billing address':'ignore','customer address':'ignore','phone':'ignore','telephone':'ignore','email':'ignore','contact':'ignore','hotel phone':'ignore',
  'booking confirmation':'ignore','hotel booking confirmation':'ignore','hotel reservation confirmation':'ignore','reservation confirmation':'ignore','reservation details':'ignore','booking details':'ignore','your booking details':'ignore','your reservation':'ignore',
  'confirmation number':'ignore','confirmation code':'ignore','reservation number':'ignore','reservation code':'ignore','booking reference':'ignore','booking number':'ignore','booking id':'ignore','itinerary number':'ignore','itinerary id':'ignore','pin':'ignore','pin code':'ignore',
  'price':'ignore','amount paid':'ignore','total paid':'ignore','paid today':'ignore','pay at property':'ignore','payment details':'ignore','balance due':'ignore','amount due':'ignore','deposit':'ignore','subtotal':'ignore','taxes':'ignore','fees':'ignore','room rate':'ignore','nightly rate':'ignore','price per night':'ignore',
  'room type':'ignore','room':'ignore','nights':'ignore','number of nights':'ignore','special requests':'ignore','notes':'ignore','check-in instructions':'ignore','check in instructions':'ignore','description':'ignore',
  'max guests':'ignore','guest capacity':'ignore','maximum occupancy':'ignore','room capacity':'ignore',
};
const HOTEL_INLINE_LABEL=/^((?:hotel name|hotel address|property name|property address|accommodation name|accommodation address|destination city|hotel city|arrival date|departure date|check[- ]?in(?: date| time)?|check[- ]?out(?: date| time)?|checkout(?: date| time)?|number of rooms|rooms booked|rooms reserved|rooms|number of guests|guest count|booked guests|guests|adults|children|grand total|booking total|reservation total|total stay price|total price|total cost|total amount|total(?: including taxes and fees)?|currency)(?:\s*\([A-Z]{3}\))?)\s+(.+)$/i;
function readHotelLabel(raw:string):{key?:HotelKey;value?:string;currency?:string;label?:string}{
  const line=raw.replace(/^\s*[•*]\s*/,'').trim();
  const separated=/^([^:]{1,65}?)(?:\s*:\s*|\s+[–—-]\s+)(.*)$/.exec(line);
  const inline=!separated?HOTEL_INLINE_LABEL.exec(line):null;
  const match=separated??inline;
  const label=normalizedLabel(match?.[1]??line);
  const tagged=/^(.*?)\s*\(([a-z]{3})\)$/.exec(label);
  const normalized=tagged?tagged[1]:label;
  const key=Object.hasOwn(HOTEL_LABELS,normalized)?HOTEL_LABELS[normalized]:undefined;
  return key?{key,value:match?.[2].trim(),currency:tagged?currencyCode(tagged[2]):undefined,label:normalized}:{};
}
const HOTEL_CONFIRMATION_HEADER=/^(?:hotel (?:reservation|booking)(?: confirmation| confirmed)?|(?:booking|reservation) confirmation|booking confirmed|your booking is confirmed|your stay is confirmed|your booking details|hotel confirmation)(?:[.!])?$/i;
function hotelEvidence(lines:string[]):boolean{
  const front=lines.slice(0,35);
  if(front.some(line=>/^(?:hotel (?:name|address|booking confirmation|reservation confirmation)|hotel confirmation|hotel (?:booking|reservation) confirmed)(?:\s*[:–—-]|\s*$)/i.test(line)))return true;
  // A general confirmation header alone could be an Airbnb or flight. Require
  // an actual explicit hotel title/provider anchor alongside hotel date labels.
  const reservation=front.some(line=>HOTEL_CONFIRMATION_HEADER.test(line));
  const hotelAnchor=front.some(line=>/^(?:booking\.com|hotels\.com|hotel reservation|hotel booking)$/i.test(line)||
    /\b(?:hotel|inn|resort|suites|guesthouse|marriott|hilton|hyatt|intercontinental|holiday inn)\b/i.test(line)&&!SECRET.test(line)&&!/^hotel in\b/i.test(line));
  const stayDates=front.some(line=>readHotelLabel(line).key==='checkIn')&&front.some(line=>readHotelLabel(line).key==='checkOut');
  return reservation&&hotelAnchor&&stayDates&&!front.some(line=>/^airbnb\b|^your trip overview\s*-\s*airbnb/i.test(line));
}
export function hasHotelConfirmationEvidence(text:string):boolean{
  return hotelEvidence(text.slice(0,32_000).split(/\r?\n/).map(line=>line.trim()).filter(Boolean));
}
function hotelName(value:string):string|undefined{
  const name=safeText(value,200);
  if(!name||!/[\p{L}]/u.test(name)||/^(?:booking\.com|hotels\.com|expedia|airbnb|agoda|trip\.com|hotel|property|accommodation|reservation|booking|thank you|welcome|your)\b(?:\s*(?:confirmation|confirmed|details|booking|reservation|is confirmed|overview))?$/i.test(name)||
    /\b(?:confirmation|reservation number|booking number|guest name|payment|card ending|PIN|passport|voucher|receipt|billing)\b/i.test(name))return undefined;
  return name;
}
function hotelAddress(value:string):string|undefined{
  const address=safeText(value,280);
  if(!address||!/[\p{L}]/u.test(address)||/^(?:guest|billing|payment|phone|telephone|reservation|confirmation|check[- ]?in|check[- ]?out|map|copy|directions|view|open|show)\b/i.test(address)||
    /(?:\+\d{7,}|\b(?:guest name|billing|payment|credit card|passport|voucher)\b)/i.test(address))return undefined;
  return address;
}
function hotelGuestCount(raw:string):number|undefined{
  const value=raw.trim();
  const integer=/^(\d{1,3})(?:\s*(?:guests?|travelers?|travellers?|persons?|people))?$/i.exec(value);
  if(integer){const n=Number(integer[1]);return n>=1&&n<=200?n:undefined;}
  const adults=/^(\d{1,3})\s+adults?(?:\s*(?:[,·+&;]|and)\s*(\d{1,3})\s+(?:children|child|kids?))?$/i.exec(value);
  if(adults){
    const n=Number(adults[1])+Number(adults[2]??0);
    return n>=1&&n<=200?n:undefined;
  }
  return undefined;
}
function hotelRoomCount(raw:string):number|undefined{
  const match=/^(\d{1,3})(?:\s+rooms?)?$/i.exec(raw.trim());
  const n=match?Number(match[1]):NaN;
  return Number.isInteger(n)&&n>=1&&n<=200?n:undefined;
}
function hotelAdultChild(raw:string,kind:'adults'|'children'):number|undefined{
  const match=new RegExp('^(\\d{1,3})(?:\\s+'+(kind==='adults'?'adults?':'(?:children|child|kids?)')+')?$','i').exec(raw.trim());
  const n=match?Number(match[1]):NaN;
  return Number.isInteger(n)&&n>=0&&n<=200?n:undefined;
}
const HOTEL_TIME='(?:\\d{1,2}:\\d{2}(?:\\s*(?:am|pm))?|\\d{1,2}\\s*(?:am|pm))';
function hotelDateAndTime(raw:string,kind:'checkIn'|'checkOut',context:TravelParseContext):{date?:string;time?:string}{
  const value=raw.trim().replace(/\s*\(local time\)\s*$/i,'');
  const only=new RegExp('^(?:(from|after|until|before|by|at)\\s+)?('+HOTEL_TIME+')$','i').exec(value);
  if(only){
    const qualifier=only[1]?.toLowerCase();
    const usable=!qualifier||qualifier==='at'||(kind==='checkIn'&&['from','after'].includes(qualifier))||(kind==='checkOut'&&['until','before','by'].includes(qualifier));
    return {time:usable?parseTime(only[2]):undefined};
  }
  const range=new RegExp('(?:\\s+|\\s*\\()('+HOTEL_TIME+')\\s*(?:-|–|—|to)\\s*('+HOTEL_TIME+')\\)?$','i').exec(value);
  if(range){return {date:parseDate(value.slice(0,range.index).trim().replace(/,$/,''),context)};}
  const single=new RegExp('(?:\\s*\\(\\s*|\\s*,?\\s+)(?:(from|after|until|before|by|at)\\s+)?('+HOTEL_TIME+')\\)?$','i').exec(value);
  if(single){
    const qualifier=single[1]?.toLowerCase();
    const usable=!qualifier||qualifier==='at'||(kind==='checkIn'&&['from','after'].includes(qualifier))||(kind==='checkOut'&&['until','before','by'].includes(qualifier));
    const datePart=value.slice(0,single.index).trim().replace(/,$/,'');
    return {date:datePart?parseDate(datePart,context):undefined,time:usable?parseTime(single[2]):undefined};
  }
  const parts=dateParts(value);
  return {date:parseDate(value,context),time:parts.time};
}
function hotelTotal(value:string,taggedCurrency?:string):ParsedPrice|undefined{
  // Only a stated whole-stay total; never infer taxes, partial payments,
  // nightly/room rates, converted estimates, or amounts due.
  if(/\b(?:per night|per room|per person|deposit|balance|remaining|excluding|excludes|not included|approx(?:imately)?|estimated|estimated exchange)\b/i.test(value))return undefined;
  const cleaned=value.trim().replace(/\s*\((?:includes?|including|incl\.?)\s+(?:all\s+)?taxes(?:\s+and\s+(?:fees|charges))?\)\s*$/i,'');
  return parsePrice(cleaned,taggedCurrency);
}
/** Hotel-aware parsing intentionally emits only whitelisted fields. */
function parseHotelTravelDetails(text:string,context:TravelParseContext):TravelDetails{
  const lines=text.slice(0,32_000).split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const result:TravelDetails={accommodationType:'hotel'};
  const values:Partial<Record<'name'|'location'|'city'|'checkIn'|'checkOut'|'checkInTime'|'checkOutTime',string[]>>={};
  const numbers:Partial<Record<'roomCount'|'bookedGuests'|'beds'|'bedrooms'|'bathrooms'|'adults'|'children',number[]>>={};
  const totals:ParsedPrice[]=[];const currencies:string[]=[];
  const put=(key:keyof typeof values,value:string|undefined)=>{if(value)(values[key]??=[]).push(value);};
  const add=(key:keyof typeof numbers,value:number|undefined)=>{if(value!==undefined)(numbers[key]??=[]).push(value);};
  const nameCandidates:string[]=[];const nativeAddresses:string[]=[];
  const explicitHotel=hotelEvidence(lines)||context.accommodationType==='hotel';
  const inGuestSection=(index:number)=>lines.slice(Math.max(index-6,0),index).some(line=>/^(?:guest information|guest details|traveler information|traveler details|billing details|billing information|payment details|primary guest|customer details)\b/i.test(line));
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    // A common Booking.com print layout: two column heading, two date lines.
    if(/^check[- ]?in\s+(?:[|·]\s*)?check[- ]?out$/i.test(line)){
      const dates=lines[i+1]??'';
      const pair=/^(.+?)\s+(?=(?:sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)\s*,?\s+)(.+)$/i.exec(dates)??/^(\d{4}-\d{2}-\d{2})\s+(\d{4}-\d{2}-\d{2})$/.exec(dates)??/^([a-z]{3,9}\s+\d{1,2},?\s+\d{4})\s+([a-z]{3,9}\s+\d{1,2},?\s+\d{4})$/i.exec(dates)??/^(\d{1,2}\s+[a-z]{3,9}\s+\d{4})\s+(\d{1,2}\s+[a-z]{3,9}\s+\d{4})$/i.exec(dates);
      if(pair){const a=hotelDateAndTime(pair[1],'checkIn',context),b=hotelDateAndTime(pair[2],'checkOut',context);put('checkIn',a.date);put('checkOut',b.date);put('checkInTime',a.time);put('checkOutTime',b.time);i++;
        const timePair=new RegExp('^('+HOTEL_TIME+')\\s+('+HOTEL_TIME+')$','i').exec(lines[i+1]??'');
        if(timePair){put('checkInTime',parseTime(timePair[1]));put('checkOutTime',parseTime(timePair[2]));i++;}
      }continue;
    }
    const label=readHotelLabel(line);
    if(label.key){
      if(label.key==='ignore')continue;
      const next=lines[i+1];const hasNext=!label.value&&Boolean(next&&!readHotelLabel(next).key);
      const value=label.value||(hasNext?next:'');if(!value)continue;
      const labelIndex=i;if(hasNext)i++;
      switch(label.key){
        case 'name':if(!inGuestSection(labelIndex))put('name',hotelName(value));break;
        case 'city':if(!inGuestSection(labelIndex))put('city',safeText(value,120));break;
        case 'address':{
          if((label.label==='address'||label.label==='location')&&inGuestSection(labelIndex))break;
          const address=hotelAddress(value);if(!address)break;
          // Join a clearly geographic second address line, not nearby guest
          // details, private references, review prose, or phone numbers.
          const continuation=lines[i+1];
          const more=!readHotelLabel(continuation??'').key&&continuation&&hotelAddress(continuation)&&/[,]|\b\d{4,6}(?:-\d{4})?\b/.test(continuation)&&!/[€£$]|^\s*\+?\d[\d ()-]{7,}$|\b(?:reference|confirmation|booking|reservation|pin|phone)\b/i.test(continuation)?continuation:undefined;
          const full=more&&address.length+more.length+2<=280?address+', '+more:address;
          put('location',full);if(more)i++;
          break;
        }
        case 'checkIn':case 'checkOut':{
          const found=hotelDateAndTime(value,label.key,context),timeKey=label.key==='checkIn'?'checkInTime':'checkOutTime';
          put(label.key,found.date);put(timeKey,found.time);
          if(!found.time&&lines[i+1]&&!readHotelLabel(lines[i+1]).key){
            const separate=hotelDateAndTime(lines[i+1],label.key,context);
            if(separate.time&&!separate.date){put(timeKey,separate.time);i++;}
          }break;
        }
        case 'checkInTime':case 'checkOutTime':{
          const found=hotelDateAndTime(value,label.key==='checkInTime'?'checkIn':'checkOut',context);put(label.key,found.time);break;
        }
        case 'roomCount':add('roomCount',hotelRoomCount(value));break;
        case 'bookedGuests':add('bookedGuests',hotelGuestCount(value));break;
        case 'adults':case 'children':add(label.key,hotelAdultChild(value,label.key));break;
        case 'beds':case 'bedrooms':case 'bathrooms':add(label.key,numericFact(value,label.key));break;
        case 'total':{const amount=hotelTotal(value,label.currency);if(amount)totals.push(amount);break;}
        case 'currency':{const currency=currencyCode(value);if(currency)currencies.push(currency);break;}
      }
      continue;
    }
    // Booking overview summary rows can explicitly state rooms and nights.
    // Require the complete row shape, not room numbers or room type names.
    const summary=/^(\d{1,3})\s+rooms?(?:\s*[,·|+]\s*\d{1,3}\s+nights?)?(?:\s*[,·|+]\s*(\d{1,3}\s+(?:guests?|adults?)(?:\s*[,·+&]\s*\d{1,3}\s+(?:children|child))?))?$/i.exec(line);
    if(summary){add('roomCount',hotelRoomCount(summary[1]));if(summary[2])add('bookedGuests',hotelGuestCount(summary[2]));continue;}
    const occupancy=/^(\d{1,3}\s+adults?\s*[,·+&]\s*\d{1,3}\s+(?:child|children))$/i.exec(line);
    if(occupancy){add('bookedGuests',hotelGuestCount(occupancy[1]));continue;}
    // A native, unlabeled hotel property heading directly before its address,
    // with a confirmation/date anchor nearby. Restrict to property words or
    // an explicit provider confirmation context; no arbitrary first line.
    if(explicitHotel&&i<24&&!inGuestSection(i)&&/\b(?:hotel|inn|resort|suites|guesthouse|lodge|marriott|hilton|hyatt|intercontinental)\b/i.test(line)){
      const name=hotelName(line);
      const around=lines.slice(Math.max(0,i-8),i+12);
      const nearbyAddress=lines.slice(i+1,i+4).some(x=>readHotelLabel(x).key==='address'||nativeAddress(x));
      if(name&&nearbyAddress&&around.some(x=>HOTEL_CONFIRMATION_HEADER.test(x)||readHotelLabel(x).key==='checkIn'))nameCandidates.push(name);
      if(name&&nativeAddress(lines[i+1]??'')&&!inGuestSection(i+1))nativeAddresses.push(lines[i+1]);
    }
  }
  for(const key of ['name','location','city','checkIn','checkOut','checkInTime','checkOutTime'] as const){const value=unique(values[key]??[]);if(value)result[key]=value;}
  if(!values.name?.length){const name=unique(nameCandidates);if(name)result.name=name;}
  if(!values.location?.length){const address=unique(nativeAddresses);if(address)result.location=address;}
  for(const key of ['roomCount','beds','bedrooms','bathrooms'] as const){const value=unique(numbers[key]??[]);if(value!==undefined)result[key]=value;}
  const guests=[...(numbers.bookedGuests??[])];
  const adults=unique(numbers.adults??[]),children=unique(numbers.children??[]);
  if(adults!==undefined&&children!==undefined&&adults+children>=1&&adults+children<=200)guests.push(adults+children);
  const booked=unique(guests);if(booked!==undefined)result.bookedGuests=booked;
  const currencyCandidates=[...currencies,...totals.flatMap(t=>t.currency?[t.currency]:[])];
  const amount=unique(totals.map(t=>t.price)),code=unique(currencyCandidates);
  if(amount!==undefined&&new Set(currencyCandidates).size<=1){
    result.price=amount;
    if(code)result.currency=code;
    else if(context.expectedCurrency?.toUpperCase()==='USD'&&totals.length&&totals.every(t=>t.bareDollar)){result.currency='USD';result.currencyNeedsReview=true;}
  }
  else if(code)result.currency=code;
  if(result.checkIn&&result.checkOut&&result.checkOut<=result.checkIn){delete result.checkIn;delete result.checkOut;}
  return result;
}

/** Parse labeled and recognizable native page text locally; never retain raw confirmation text. */
export function parseTravelDetails(text: string, context: TravelParseContext = {}): TravelDetails {
  if(context.kind==='stay'&&(context.accommodationType==='hotel'||(!context.accommodationType&&hasHotelConfirmationEvidence(text))))return parseHotelTravelDetails(text,context);
  const lines = context.kind==='activity'?activityImportLines(text):text.slice(0, 32_000).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const listingHeader=context.kind==='stay'?nativeListingHeader(lines):undefined;
  const strings: Partial<Record<keyof TravelDetails, string[]>> = {};
  const numberFields = { bedrooms: [] as number[], bathrooms: [] as number[], guests: [] as number[], bookedGuests: [] as number[], beds: [] as number[] };
  const genericRoomFacts:RoomFact[]=[];
  const labeledRoomFacts:RoomFact[]=[];
  const prices: ParsedPrice[] = [];
  const totals: ParsedPrice[] = [];
  const fromPrices: ParsedPrice[] = [];
  const nativeNames: string[] = [];
  const listingLocations: string[] = [];
  const nativeAddresses: string[] = [];
  const standaloneStayNames: string[] = [];
  const push = (key: keyof TravelDetails, value?: string) => {
    if (value !== undefined) (strings[key] ??= []).push(value);
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    // OCR can read the two reservation columns row-wise. Only parse this exact
    // heading plus a two-date row; otherwise leave the layout for manual review.
    if (context.kind === 'stay' && /^check[- ]?in\s+(?:[|·]\s*)?check[- ]?out$/i.test(line)) {
      const dates = lines[index + 1] ?? '';
      const weekdayPair = /^(.+?)\s+(?=(?:sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)\s*,?\s+)(.+)$/i.exec(dates);
      const isoPair = /^(\d{4}-\d{2}-\d{2})\s+(\d{4}-\d{2}-\d{2})$/.exec(dates);
      const pair = weekdayPair ?? isoPair;
      if (pair) {
        push('checkIn', parseDate(pair[1], context));
        push('checkOut', parseDate(pair[2], context));
        index++;
        const times = lines[index + 1] ?? '';
        const timePair = /^(\d{1,2}:\d{2}(?:\s*(?:am|pm))?|\d{1,2}\s*(?:am|pm))\s+(\d{1,2}:\d{2}(?:\s*(?:am|pm))?|\d{1,2}\s*(?:am|pm))$/i.exec(times);
        if (timePair) {
          push('checkInTime', parseTime(timePair[1]));
          push('checkOutTime', parseTime(timePair[2]));
          index++;
        }
      }
      continue;
    }
    const labeled = identifyLabel(line);
    if (labeled.key) {
      const key = labeled.key;
      if (key === 'ignore') continue;
      const next = lines[index + 1];
      const fromNext = !labeled.value && Boolean(next && !identifyLabel(next).key);
      const value = labeled.value || (fromNext ? next : '');
      if (!value) continue;
      // Skip a consumed continuation line rather than reinterpreting "10 guests"
      // in a booked-guests section as maximum occupancy.
      if (fromNext) index++;
      switch (key) {
        case 'name': case 'location': case 'description': push(key, safeText(value, key === 'description' ? 1000 : 200)); break;
        case 'gettingThere': { const address=nativeAddress(value);if(address)nativeAddresses.push(address);break; }
        case 'duration': {
          const duration = safeText(value, 80);
          if (duration && /\b\d+(?:[.,]\d+)?\s*(?:hours?|hrs?|minutes?|mins?|days?|weeks?|h|m)\b/i.test(duration)) push(key, duration);
          break;
        }
        case 'bedrooms': case 'bathrooms': case 'guests': case 'bookedGuests': case 'beds': {
          if(key==='guests'){
            const fact=capacityFact(value);if(fact)labeledRoomFacts.push(fact);
          }else{
            const n=numericFact(value,key);
            if(n!==undefined){numberFields[key].push(n);if(key!=='bookedGuests')labeledRoomFacts.push({key,number:n});}
          }
          break;
        }
        case 'checkIn': case 'checkOut': {
          const timeKey = key === 'checkIn' ? 'checkInTime' : 'checkOutTime';
          const details = dateParts(value);
          push(key, parseDate(value, context));
          // The old context-free parser stays backward-compatible; native block
          // time extraction is explicitly enabled for stay import.
          if (context.kind === 'stay') {
            const separateTime = lines[index + 1] ? parseTime(lines[index + 1]) : undefined;
            push(timeKey, details.time ?? separateTime);
            if (separateTime && !details.time) index++;
          }
          break;
        }
        case 'checkInTime': case 'checkOutTime': push(key, parseTime(value)); break;
        case 'currency': push(key, currencyCode(value)); break;
        case 'price': case 'totalPrice': case 'fromPrice': {
          // A "From" rate is an activity estimate, never a stay total.
          if (key === 'fromPrice' && context.kind !== 'activity') break;
          const price = parsePrice(value, labeled.currency);
          if (price) (key === 'totalPrice' ? totals : key === 'fromPrice' ? fromPrices : prices).push(price);
          break;
        }
      }
      continue;
    }

    // Airbnb room summaries often contain "Villa in City · ★New · 3 bedrooms ·
    // 4 beds · 2 baths". Parse exact bullet facts, not arbitrary prose.
    const bullets = roomParts(line);
    const facts = bullets.flatMap(roomFactsFromPart);
    genericRoomFacts.push(...facts);

    // Anchored preview heading. Prefer a nearby specific property heading over
    // the generic "Villa in City" listing type. Keep only a matching unique name.
    if (context.kind === 'stay' && !listingHeader && facts.length && LISTING_HEADING.test(bullets[0]??'')) {
      const typeLocation = /\s+in\s+(.+)$/i.exec(bullets[0])?.[1];
      const location = typeLocation ? safeText(typeLocation, 120) : undefined;
      if (location) listingLocations.push(location);
      const nearby = [lines[index - 1], lines[index + 1]].filter(Boolean).map(nativeHeading).filter((heading): heading is string =>
        Boolean(heading && /\b(?:casa|villa|hotel|boutique|house|home|resort|apartment|condo|suite|lodge|cabin|retreat|cottage)\b/i.test(heading)));
      const specific = unique(nearby);
      nativeNames.push(specific ?? bullets[0]);
    }

    // A specific property heading at the top of a reservation capture is also
    // usable when nearby reservation/check-in anchors identify this as a stay.
    if (context.kind === 'stay' && index < 5 && !facts.length) {
      const title = nativeHeading(line);
      if (title && /\b(?:casa|villa|hotel|boutique|house|home|resort|apartment|condo|suite|lodge|cabin|retreat|cottage)\b/i.test(title) &&
        lines.slice(index + 1, index + 10).some(candidate =>
          /^reservation details$|^check[- ]?in(?:\b|\s*:)/i.test(candidate))) {
        standaloneStayNames.push(title);
      }
    }

    // A printed Trip.com activity page has an explicit Product ID and
    // breadcrumb ending in "local experience". Only use those paired
    // structural anchors, not an arbitrary title or recommendation.
    if(context.kind==='activity'&&/^product id\s*(?::\s*\d{1,20})?$/i.test(line)&&index>1){
      const idInline=/\d{1,20}$/.test(line);
      const followingId=lines[index+1]===':'?lines[index+2]:lines[index+1];
      const title=nativeHeading(lines[index-1].replace(/\s*\|\s*Trip\.com$/i,''));
      const previous=lines.slice(Math.max(0,index-6),index-1);
      const place=unique(previous.map(candidate=>/^(.{2,120}?) local experiences?$/i.exec(candidate)?.[1]).filter((value):value is string=>Boolean(value)));
      if(title&&place&&(idInline||/^\d{1,20}$/.test(followingId??''))){
        nativeNames.push(title);
        const clean=safeText(place,120);if(clean)listingLocations.push(clean);
      }
    }

    // Activity provider title immediately before an explicit rating and "From" rate.
    // Strong structural anchors prevent treating arbitrary first lines as titles.
    if (context.kind === 'activity' && /^\d(?:\.\d{1,2})?\s*\/\s*5(?:\s*\(\d+\))?$/.test(line)
      && lines.slice(index + 1, index + 5).some(candidate => identifyLabel(candidate).key === 'fromPrice')) {
      const heading = lines[index - 1] && nativeHeading(lines[index - 1]);
      if (heading && /\b(?:tour|kayak(?:ing)?|snorkel(?:ing)?|cruise|experience|hike|trek|excursion|walk|adventure|lesson|class|trip|museum|ride|sail|safari|diving)\b/i.test(heading)) {
        nativeNames.push(heading);
      }
    }
  }

  const result: TravelDetails = {};
  for (const key of ['name', 'location', 'checkIn', 'checkOut', 'checkInTime', 'checkOutTime', 'duration', 'description'] as const) {
    const value = unique(strings[key] ?? []);
    if (value !== undefined) result[key] = value;
  }
  if (!strings.name?.length) {
    const heading = listingHeader ? listingHeader.name ?? (listingHeader.location ? unique(standaloneStayNames) : undefined) : unique(nativeNames.length ? nativeNames : standaloneStayNames);
    if (heading) result.name = heading;
  }
  if (!strings.location?.length) {
    // Printed reservation overviews can repeat a shortened street address and
    // later show the complete address. Accept the fuller address only when all
    // the other explicit Getting there addresses are matching prefixes.
    const normalizeAddress = (input:string) => input.toLowerCase().replace(/[,.;\s]+/g,' ').trim();
    const byLength=[...nativeAddresses].sort((a,b)=>normalizeAddress(b).length-normalizeAddress(a).length);
    const longest=byLength[0];
    const fullNative=longest&&byLength.every(address=>normalizeAddress(longest)===normalizeAddress(address)||normalizeAddress(longest).startsWith(normalizeAddress(address)+' '))?longest:undefined;
    const location = fullNative ?? (nativeAddresses.length?undefined:listingHeader?listingHeader.location:unique(listingLocations));
    if (location) result.location = location;
  }
  const fallback=resolveRoomFacts(listingHeader?labeledRoomFacts:[...labeledRoomFacts,...genericRoomFacts]);
  for(const key of ROOM_KEYS){
    if(listingHeader?.conflicts.has(key))continue;
    const headerValue=listingHeader?.facts[key];
    const value=headerValue??fallback.facts[key];
    if(value!==undefined){
      result[key]=value;
      if(key==='guests'&&(headerValue!==undefined?listingHeader?.guestCapacityAtLeast:fallback.guestCapacityAtLeast))result.guestCapacityAtLeast=true;
    }
  }
  const bookedGuests=unique(numberFields.bookedGuests);if(bookedGuests!==undefined)result.bookedGuests=bookedGuests;
  // Totals take precedence over prices, which take precedence over "From"
  // estimates. Conflicting amounts or currencies remain unpopulated.
  const candidates = totals.length ? totals : prices.length ? prices : fromPrices;
  const amount = unique(candidates.map(candidate => candidate.price));
  const currencies = [...(strings.currency ?? []), ...candidates.flatMap(candidate => candidate.currency ? [candidate.currency] : [])];
  const currency = unique(currencies);
  if (amount !== undefined && new Set(currencies).size <= 1 && !(context.kind === 'activity' && amount === 0 && /\b(?:sold out|out of stock|unavailable|not available)\b/i.test(text))) {
    result.price = amount;
    if (!totals.length && !prices.length && fromPrices.length) result.priceIsFrom = true;
    // "$" is not inherently USD. Fill USD only with explicit caller-provided
    // user selection, and surface that assumption before the traveler saves.
    if (!currencies.length && context.expectedCurrency?.toUpperCase() === 'USD' &&
        candidates.length && candidates.every(candidate => candidate.bareDollar)) {
      result.currency = 'USD';
      result.currencyNeedsReview = true;
    }
  }
  if (currency !== undefined) result.currency = currency;
  if (result.checkIn && result.checkOut && result.checkOut <= result.checkIn) {
    delete result.checkIn;
    delete result.checkOut;
  }
  return result;
}

/** Apply only an unambiguous amount/currency pair; never re-label an existing amount. */
export function importedPricing(text: string, parsed: TravelDetails, kind: 'stay' | 'activity'): { price: string; currency: string; priceBasis: 'unspecified' | 'per_person' | 'total' } | null {
  if (parsed.price === undefined || !parsed.currency) return null;
  if(kind==='stay'&&parsed.accommodationType==='hotel'){
    const checked=parseHotelTravelDetails(text,{kind:'stay',accommodationType:'hotel',expectedCurrency:parsed.currency});
    return checked.price===parsed.price&&checked.currency===parsed.currency?{price:String(parsed.price),currency:parsed.currency,priceBasis:'total'}:null;
  }
  const lines = kind==='activity'?activityImportLines(text):text.slice(0, 32_000).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const matched: ('unspecified' | 'per_person' | 'total')[] = [];
  for (let index = 0; index < lines.length; index++) {
    const label = identifyLabel(lines[index]);
    if (label.key !== 'price' && label.key !== 'totalPrice' && label.key !== 'fromPrice') continue;
    if (label.key === 'fromPrice' && kind !== 'activity') continue;
    const fromNext = !label.value && Boolean(lines[index + 1] && !identifyLabel(lines[index + 1]).key);
    const value = label.value || (fromNext ? lines[index + 1] : '');
    const candidate = parsePrice(value, label.currency);
    if (!candidate || candidate.price !== parsed.price || (candidate.currency && candidate.currency !== parsed.currency)) continue;
    // Associate the basis with the actual selected amount, not unrelated section
    // headers or a failed/invalid price elsewhere in pasted material.
    const following = lines[index + (fromNext ? 2 : 1)] ?? '';
    const perPerson = /\bper\s+(?:person|adult|guest)\b/i.test(lines[index]) ||
      /(?:\/|\bper\s+)(?:person|adult|guest)\s*$/i.test(value) ||
      /^per (?:person|adult|guest)$/i.test(following);
    matched.push(label.key === 'totalPrice' ? 'total' : perPerson ? 'per_person' : 'unspecified');
  }
  if (!matched.length) return null;
  const priceBasis = matched.includes('total') ? 'total' : matched.includes('per_person') ? 'per_person' : 'unspecified';
  if (kind === 'stay' && priceBasis !== 'total') return null;
  return { price: parsed.price.toString(), currency: parsed.currency, priceBasis };
}

/** Only an explicitly labeled maximum or a property-header guest fact can
 * populate capacity. Reservation/picker counts are not occupancy evidence. */
export function importedStayCapacityDetails(text: string,accommodationType?:AccommodationType): CapacityDetails|undefined {
  // Hotel booking guest counts and per-room capacity are not property capacity.
  if(accommodationType==='hotel'||(!accommodationType&&hasHotelConfirmationEvidence(text)))return undefined;
  const lines=text.slice(0,32_000).split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const header=nativeListingHeader(lines);
  if(header?.conflicts.has('guests'))return undefined;
  const capacity:RoomFact[]=[];
  if(header?.facts.guests!==undefined)capacity.push({key:'guests',number:header.facts.guests,...(header.guestCapacityAtLeast?{atLeast:true}:{})});
  for(let index=0;index<lines.length;index++){
    if(!/^\s*(?:guest capacity|max guests|capacity)\s*(?::|[–—-]|$)/i.test(lines[index]))continue;
    const label=identifyLabel(lines[index]);
    const next=lines[index+1];
    const value=label.value||(!identifyLabel(next??'').key?next:'');
    if(value){const fact=capacityFact(value);if(fact)capacity.push(fact);}
  }
  const resolved=resolveRoomFacts(capacity);
  if(resolved.facts.guests===undefined)return undefined;
  return {value:resolved.facts.guests,atLeast:resolved.guestCapacityAtLeast};
}

/** Legacy number-only accessor; new callers must preserve the lower-bound flag. */
export function importedStayCapacity(text: string): number|undefined {
  return importedStayCapacityDetails(text)?.value;
}
