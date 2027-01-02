/**
 * Local-only parsing for travel links and user-pasted booking details.
 *
 * Classification is for a link preview form, not authorization to fetch a URL.
 * Never send Airbnb reservation URLs (or raw confirmation text) to an importer,
 * logs, analytics, or trip storage; keep only the fields the traveler reviews.
 */
export type TravelUrlKind = 'airbnb-listing' | 'airbnb-reservation' | 'public' | 'invalid';

export interface TravelUrlClassification {
  kind: TravelUrlKind;
  url?: string;
}

export interface TravelDetails {
  name?: string;
  location?: string;
  price?: number;
  currency?: string;
  bedrooms?: number;
  bathrooms?: number;
  guests?: number;
  checkIn?: string;
  checkOut?: string;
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

type Label = keyof TravelDetails | 'totalPrice' | 'ignore';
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
  'baths': 'bathrooms',
  'guests': 'guests', 'guest count': 'guests', 'number of guests': 'guests',
  'guest capacity': 'guests', 'capacity': 'guests', 'max guests': 'guests',
  'check-in': 'checkIn', 'check in': 'checkIn', 'checkin': 'checkIn',
  'check-in date': 'checkIn', 'check in date': 'checkIn',
  'check-out': 'checkOut', 'check out': 'checkOut', 'checkout': 'checkOut',
  'check-out date': 'checkOut', 'check out date': 'checkOut',
  'price': 'price', 'estimated price': 'price', 'cost': 'price', 'estimated cost': 'price',
  'price per person': 'price', 'price per adult': 'price', 'cost per person': 'price',
  'price per guest': 'price', 'per person price': 'price',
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
const SECRET = /https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:password|passcode|door\s*(?:code|pin)|entry\s*(?:code|pin)|access\s*(?:code|token|pin)|confirmation\s*(?:code|number)|booking\s*(?:reference|number|code|confirmation)|reservation\s*(?:code|number|confirmation)|lockbox|one[- ]time\s*code|otp|pin\s*[:#-]?\s*\d{3,}|payment\s*card|credit\s*card|api\s*key)\b/i;

function normalizedLabel(raw: string): string {
  return raw.trim().toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ');
}

function identifyLabel(raw: string): { key?: Label; value?: string; currency?: string } {
  const line = raw.replace(/^\s*[•*]\s*/, '').trim();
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
  if (!text || text.length > max || SECRET.test(text) || /<[^>]+>|[\x00-\x1f\x7f]/.test(text)) return undefined;
  return text;
}

function numericFact(value: string, unit: Label) {
  const tail = unit === 'guests' ? '(?:guests?|people|persons?|adults?)' :
    unit === 'bedrooms' ? '(?:bedrooms?)' : '(?:baths?|bathrooms?)';
  const match = new RegExp('^(\\d{1,3}(?:[.,]\\d)?)\\s*(?:' + tail + ')?$', 'i').exec(value.trim());
  if (!match) return undefined;
  const number = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(number) || number < 0 || number > 100) return undefined;
  if (unit === 'guests' && (number < 1 || !Number.isInteger(number))) return undefined;
  if (unit === 'bedrooms' && !Number.isInteger(number)) return undefined;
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

function parsePrice(value: string, taggedCurrency?: string): { price: number; currency?: string } | undefined {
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
  return { price, ...(currency ? { currency } : {}) };
}

const MONTHS: Record<string, number> = {
  jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12,
};

function isoDate(year: number, month: number, day: number): string | undefined {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return date.toISOString().slice(0, 10);
}

function parseDate(raw: string): string | undefined {
  // Do not guess a missing year or a locale-dependent month/day order.
  const value = raw.trim().replace(/^(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\s*,?\s+/i, '');
  const datePart = value.replace(/(?:\s+(?:at\s+)?\d{1,2}:\d{2}\s*(?:am|pm)?|T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?)$/i, '').trim();
  let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(datePart);
  if (match) return isoDate(Number(match[1]), Number(match[2]), Number(match[3]));
  const monthFirst = /^([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s+(\d{4})$/i.exec(datePart);
  if (monthFirst) return isoDate(Number(monthFirst[3]), MONTHS[monthFirst[1].slice(0, 3).toLowerCase()] ?? 0, Number(monthFirst[2]));
  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\s*,?\s+(\d{4})$/i.exec(datePart);
  if (dayFirst) return isoDate(Number(dayFirst[3]), MONTHS[dayFirst[2].slice(0, 3).toLowerCase()] ?? 0, Number(dayFirst[1]));
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(datePart);
  if (match) {
    const a = Number(match[1]), b = Number(match[2]), year = Number(match[3]);
    if (a > 12 && b <= 12) return isoDate(year, b, a);
    if (b > 12 && a <= 12) return isoDate(year, a, b);
  }
  return undefined;
}

function unique<T>(values: T[]): T | undefined {
  return new Set(values).size === 1 ? values[0] : undefined;
}

/** Parse only labeled text and common room facts, never retain the raw confirmation. */
export function parseTravelDetails(text: string): TravelDetails {
  const lines = text.slice(0, 32_000).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const strings: Partial<Record<keyof TravelDetails, string[]>> = {};
  const numberFields = { bedrooms: [] as number[], bathrooms: [] as number[], guests: [] as number[] };
  const prices: { price: number; currency?: string }[] = [];
  const totals: { price: number; currency?: string }[] = [];
  const push = (key: keyof TravelDetails, value?: string) => {
    if (value !== undefined) (strings[key] ??= []).push(value);
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const labeled = identifyLabel(line);
    if (labeled.key) {
      const key = labeled.key;
      if (key === 'ignore') continue;
      const next = lines[index + 1];
      const value = labeled.value || (next && !identifyLabel(next).key ? next : '');
      if (!value) continue;
      switch (key) {
        case 'name': case 'location': case 'description': push(key, safeText(value, key === 'description' ? 1000 : 200)); break;
        case 'duration': {
          const duration = safeText(value, 80);
          if (duration && /\b\d+(?:[.,]\d+)?\s*(?:hours?|hrs?|minutes?|mins?|days?|weeks?|h|m)\b/i.test(duration)) push(key, duration);
          break;
        }
        case 'bedrooms': case 'bathrooms': case 'guests': {
          const n = numericFact(value, key);
          if (n !== undefined) numberFields[key].push(n);
          break;
        }
        case 'checkIn': case 'checkOut': push(key, parseDate(value)); break;
        case 'currency': push(key, currencyCode(value)); break;
        case 'price': case 'totalPrice': {
          const price = parsePrice(value, labeled.currency);
          if (price) (key === 'totalPrice' ? totals : prices).push(price);
          break;
        }
      }
      continue;
    }

    // Airbnb room summaries often have unlabeled bullet facts:
    // "6 guests · 3 bedrooms · 2.5 baths". Never scrape arbitrary prose.
    for (const fact of line.split(/[·•|]/)) {
      const room = /^(\d{1,3}(?:[.,]\d)?)\s+(guests?|bedrooms?|baths?|bathrooms?)$/i.exec(fact.trim());
      if (!room) continue;
      const key = room[2].toLowerCase().startsWith('guest') ? 'guests' : room[2].toLowerCase().startsWith('bedroom') ? 'bedrooms' : 'bathrooms';
      const n = numericFact(room[1], key);
      if (n !== undefined) numberFields[key].push(n);
    }
  }

  const result: TravelDetails = {};
  for (const key of ['name', 'location', 'checkIn', 'checkOut', 'duration', 'description'] as const) {
    const value = unique(strings[key] ?? []);
    if (value !== undefined) result[key] = value;
  }
  for (const key of ['bedrooms', 'bathrooms', 'guests'] as const) {
    const value = unique(numberFields[key]);
    if (value !== undefined) result[key] = value;
  }
  // Totals take precedence over other price labels. Conflicting totals are left blank.
  const candidates = totals.length ? totals : prices;
  const amount = unique(candidates.map(candidate => candidate.price));
  const currencies = [...(strings.currency ?? []), ...candidates.flatMap(candidate => candidate.currency ? [candidate.currency] : [])];
  const currency = unique(currencies);
  // If currencies conflict, don't silently attach the wrong unit to the amount.
  if (amount !== undefined && new Set(currencies).size <= 1) result.price = amount;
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
  const total = /(?:^|\n)\s*(?:(?:booking|grand)\s+total|total(?:\s+(?:price|amount|cost))?)(?:\s*\([a-z]{3}\))?\s*(?:[:–—-]|$)/i.test(text);
  const perPerson = /(?:^|\n)\s*(?:estimated\s+)?(?:price|cost)\s+per\s+(?:person|adult|guest)|(?:^|\n)\s*per person price\b|\b(?:USD|EUR|COP|GBP|CAD|MXN|\$)\s*\d[^\n]{0,35}(?:\/|per\s+)(?:person|adult|guest)\b/i.test(text);
  const priceBasis = total ? 'total' : perPerson ? 'per_person' : 'unspecified';
  if (kind === 'stay' && priceBasis !== 'total') return null;
  return { price: parsed.price.toString(), currency: parsed.currency, priceBasis };
}

/** Guest counts on receipts may mean booked travelers. Import only explicit maximum capacity. */
export function importedStayCapacity(text: string): number | undefined {
  const lines = text.split(/\r?\n/);
  const capacity: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    if (/^\s*(?:guest capacity|max guests|capacity)\s*(?::|[–—-]|$)/i.test(lines[index])) {
      capacity.push(lines[index]);
      if (!/[:–—-]\s*\S/.test(lines[index]) && index + 1 < lines.length) capacity.push(lines[index + 1]);
    }
  }
  return parseTravelDetails(capacity.join('\n')).guests;
}
