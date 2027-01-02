/**
 * Personal/noncommercial Open-Meteo weather data. No account or API key needed.
 * Official docs: https://open-meteo.com/en/docs and /docs/geocoding-api
 * Terms: https://open-meteo.com/en/terms. Data: CC BY 4.0.
 * Only generic destination city/region/country and resolved public coordinates
 * are sent, never trip IDs, travelers, booking details, or dates.
 */
export interface WeatherLocation {
  name: string;
  country: string;
  region?: string;
  latitude: number;
  longitude: number;
}
export interface WeatherDay {
  date: string;
  code: number | null;
  high: number | null;
  low: number | null;
  rain: number | null;
}
export interface TripWeatherData {
  location: WeatherLocation;
  timezone: string;
  current: {
    time: string;
    temperature: number;
    feelsLike: number | null;
    code: number | null;
    isDay: boolean;
    humidity: number | null;
  };
  days: WeatherDay[];
}
export type WeatherResult = { status: 'ready'; weather: TripWeatherData } |
  { status: 'ambiguous' | 'not_found' | 'invalid' | 'unavailable' };

const GEO_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';
const WEATHER_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const MAX_BYTES = 160_000;
const MAX_LOCATIONS = 50;
const TIMEOUT = 6000;
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; value: TripWeatherData }>();
type Obj = Record<string, unknown>;

function object(value: unknown): Obj | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Obj : undefined;
}
function finite(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;
}
function text(value: unknown, max = 100): string | undefined {
  if (typeof value !== 'string') return undefined;
  const clean = value.trim();
  return clean && clean.length <= max && !/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(clean) ? clean : undefined;
}
function normalize(name: string): string {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface LocationQuery { city: string; qualifier?: string; region?: string; }
export function weatherLocationQuery(destination: string): LocationQuery | null {
  // Only send city-like strings. Never forward arbitrary addresses, URLs,
  // emails, booking codes or secret text in a destination field.
  if (typeof destination !== 'string' || destination.length > 120 || /[\x00-\x1f\x7f]/u.test(destination)) return null;
  const parts = destination.split(',').map(part => part.trim());
  if (parts.length > 3 || parts.some(part => !/^[\p{L}\p{M}][\p{L}\p{M} .’'\-]{1,59}$/u.test(part))) return null;
  return { city: parts[0], ...(parts.length > 1 ? { qualifier: parts[parts.length - 1] } : {}), ...(parts.length === 3 ? { region: parts[1] } : {}) };
}

export function geocodingWeatherUrl(query: LocationQuery): string {
  // The provider documents exact country/admin qualifiers after one comma.
  // Additional explicit region is checked independently against the result.
  const url = new URL(GEO_ENDPOINT);
  url.search = new URLSearchParams({
    name: query.qualifier ? `${query.city}, ${query.qualifier}` : query.city,
    count: String(MAX_LOCATIONS),
    language: 'en',
    format: 'json',
  }).toString();
  return url.toString();
}

type LocationCandidate = WeatherLocation & { feature: string; population: number; areaNames: string[]; countryCode: string; };
function candidate(value: unknown): LocationCandidate | null {
  const item = object(value);
  const name = text(item?.name);
  const country = text(item?.country);
  const feature = text(item?.feature_code, 12);
  const latitude = finite(item?.latitude, -90, 90);
  const longitude = finite(item?.longitude, -180, 180);
  if (!name || !country || !feature || !/^PPL[A-Z0-9]*$/.test(feature) || latitude === null || longitude === null) return null;
  const region = text(item?.admin1);
  return {
    name, country, region, latitude, longitude, feature,
    population: finite(item?.population, 0, 100_000_000) ?? 0,
    areaNames: [item?.admin1, item?.admin2, item?.admin3, item?.admin4].map(v => text(v)).filter((v): v is string => Boolean(v)),
    countryCode: text(item?.country_code, 2) ?? '',
  };
}
function areaName(value: string): string {
  return normalize(value).replace(/^(?:department of|departamento de|province of|provincia de|region of)\s+/u, '').replace(/\s+(?:department|province|state|region)$/u, '');
}
function matchRegion(value: LocationCandidate, region: string): boolean {
  return value.areaNames.some(area => normalize(area) === normalize(region) || areaName(area) === areaName(region));
}
function publicLocation(value: LocationCandidate): WeatherLocation {
  return { name: value.name, country: value.country, ...(value.region ? { region: value.region } : {}), latitude: value.latitude, longitude: value.longitude };
}
export function resolveWeatherLocation(query: LocationQuery, json: unknown): { status: 'resolved'; location: WeatherLocation } | { status: 'ambiguous' | 'not_found' } {
  const raw = object(json)?.results;
  if (!Array.isArray(raw) || raw.length === 0) return { status: 'not_found' };
  const exact = raw.slice(0, MAX_LOCATIONS).flatMap(item => {
    const found = candidate(item);
    if (!found || normalize(found.name) !== normalize(query.city)) return [];
    if (query.region && !matchRegion(found, query.region)) return [];
    if (query.qualifier) {
      // Open-Meteo has already applied its exact country/admin qualifier; we
      // independently verify full names. Two-letter region codes are accepted
      // by the official API (and are not always present in the result payload).
      const match = normalize(found.country) === normalize(query.qualifier) ||
        normalize(found.countryCode) === normalize(query.qualifier) ||
        matchRegion(found, query.qualifier) ||
        (/^[A-Za-z]{2}$/.test(query.qualifier) && !query.region);
      if (!match) return [];
    }
    return [found];
  });
  const unique = [...new Map(exact.map(item => [`${item.latitude.toFixed(4)},${item.longitude.toFixed(4)},${item.countryCode}`, item])).values()];
  if (!unique.length) return { status: 'not_found' };
  // Never silently choose one country/region over another. If 50 results
  // were returned, assume the search might have been truncated.
  if (raw.length >= MAX_LOCATIONS) return { status: 'ambiguous' };
  if (unique.length === 1) return { status: 'resolved', location: publicLocation(unique[0]) };

  // Country-qualified major cities can share a name with rural settlements
  // (e.g. Cartagena, Colombia). A unique verified administrative city of
  // >=100k inhabitants is a distinct city match when every other exact result
  // is a non-administrative settlement with <10k population or unknown size.
  // The resolved region and country are always displayed to the traveler.
  // No match is chosen when more than one major/administrative city remains.
  const sameCountry = new Set(unique.map(item => item.countryCode)).size === 1;
  const administrative = unique.filter(item => /^PPL(?:C|A\d?)$/.test(item.feature) && item.population >= 100_000);
  if (query.qualifier && sameCountry && administrative.length === 1 &&
      unique.every(item => item === administrative[0] || (/^PPL(?:L|X)?$/.test(item.feature) && item.population < 10_000))) {
    return { status: 'resolved', location: publicLocation(administrative[0]) };
  }
  return { status: 'ambiguous' };
}

export function forecastWeatherUrl(location: WeatherLocation): string {
  const url = new URL(WEATHER_ENDPOINT);
  url.search = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: 'temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    forecast_days: '7',
    temperature_unit: 'fahrenheit',
    timezone: 'auto',
  }).toString();
  return url.toString();
}
function dateString(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value ? value : undefined;
}

export function parseWeatherForecast(location: WeatherLocation, json: unknown): TripWeatherData | null {
  const root = object(json), current = object(root?.current), daily = object(root?.daily), units = object(root?.current_units), dailyUnits = object(root?.daily_units);
  if (!current || !daily || units?.temperature_2m !== '°F' ||
      dailyUnits?.temperature_2m_max !== '°F' || dailyUnits?.temperature_2m_min !== '°F') return null;
  const time = text(current.time, 32);
  const timezone = text(root?.timezone, 60);
  const temperature = finite(current.temperature_2m, -150, 160);
  if (!time || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time) ||
      !dateString(time.slice(0,10)) || !timezone || temperature === null) return null;
  const dates = daily.time;
  const codes = daily.weather_code;
  const highs = daily.temperature_2m_max;
  const lows = daily.temperature_2m_min;
  const rains = daily.precipitation_probability_max;
  if (!Array.isArray(dates) || dates.length < 1 || dates.length > 7 ||
      ![codes, highs, lows, rains].every(arr => Array.isArray(arr) && arr.length === dates.length)) return null;
  const days: WeatherDay[] = [];
  for (let index = 0; index < dates.length; index++) {
    const date = dateString(dates[index]);
    if (!date || (index === 0 && date !== time.slice(0,10)) || (index > 0 && date <= days[index-1].date)) return null;
    days.push({
      date,
      code: finite((codes as unknown[])[index], 0, 99),
      high: finite((highs as unknown[])[index], -150, 160),
      low: finite((lows as unknown[])[index], -150, 160),
      rain: dailyUnits?.precipitation_probability_max === '%' ? finite((rains as unknown[])[index], 0, 100) : null,
    });
  }
  return {
    location, timezone,
    current: {
      time, temperature,
      feelsLike: units?.apparent_temperature === '°F' ? finite(current.apparent_temperature, -150, 180) : null,
      code: finite(current.weather_code, 0, 99),
      isDay: current.is_day !== 0,
      humidity: units?.relative_humidity_2m === '%' ? finite(current.relative_humidity_2m, 0, 100) : null,
    }, days,
  };
}

export type ForecastCoverage = 'no_dates' | 'outside' | 'partial' | 'within';
export function weatherTripDays(days: readonly Pick<WeatherDay, 'date'>[], startDate?: string | null, endDate?: string | null): { coverage: ForecastCoverage; tripDays: string[] } {
  const start = dateString(startDate);
  const end = dateString(endDate) ?? start;
  if (!start || !end || end < start) return { coverage: 'no_dates', tripDays: [] };
  const tripDays = days.map(day => day.date).filter(date => date >= start && date <= end);
  if (!tripDays.length) return { coverage: 'outside', tripDays };
  const within = days.length > 0 && start >= days[0].date && end <= days[days.length-1].date;
  return { coverage: within ? 'within' : 'partial', tripDays };
}

export type WeatherIconKind = 'sun' | 'partly' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm' | 'unknown';
export function weatherCondition(code: number | null, isDay = true): { label: string; icon: WeatherIconKind } {
  if (code === 0) return { label: isDay ? 'Clear sky' : 'Clear night', icon: 'sun' };
  if (code === 1) return { label: 'Mainly clear', icon: 'partly' };
  if (code === 2) return { label: 'Partly cloudy', icon: 'partly' };
  if (code === 3) return { label: 'Overcast', icon: 'cloud' };
  if (code === 45 || code === 48) return { label: 'Fog', icon: 'fog' };
  if (code !== null && [51, 53, 55, 56, 57].includes(code)) return { label: 'Drizzle', icon: 'rain' };
  if (code !== null && [61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { label: 'Rain', icon: 'rain' };
  if (code !== null && [71, 73, 75, 77, 85, 86].includes(code)) return { label: 'Snow', icon: 'snow' };
  if (code !== null && [95, 96, 99].includes(code)) return { label: 'Thunderstorms', icon: 'storm' };
  return { label: 'Conditions unavailable', icon: 'unknown' };
}

async function boundedJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) throw new Error('Cancelled');
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, TIMEOUT);
  try {
    const response = await fetch(url, {
      method: 'GET', mode: 'cors', credentials: 'omit',
      redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store', signal: controller.signal,
    });
    if (!response.ok || !response.body || Number(response.headers.get('content-length') || 0) > MAX_BYTES) throw new Error('Provider unavailable');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let result = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) { await reader.cancel(); throw new Error('Provider response too large'); }
      result += decoder.decode(value, { stream: true });
    }
    return JSON.parse(result + decoder.decode());
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

export async function loadTripWeather(destination: string, signal?: AbortSignal, refresh = false): Promise<WeatherResult> {
  const query = weatherLocationQuery(destination);
  if (!query) return { status: 'invalid' };
  const key = normalize(destination);
  const cached = cache.get(key);
  if (!refresh && cached && Date.now() - cached.at < CACHE_MS) return { status: 'ready', weather: cached.value };
  try {
    const geo = await boundedJson(geocodingWeatherUrl(query), signal);
    const resolved = resolveWeatherLocation(query, geo);
    if (resolved.status !== 'resolved') return resolved;
    const weather = parseWeatherForecast(resolved.location, await boundedJson(forecastWeatherUrl(resolved.location), signal));
    if (!weather) return { status: 'unavailable' };
    if (cache.size >= 32) cache.delete(cache.keys().next().value ?? '');
    cache.set(key, { at: Date.now(), value: weather });
    return { status: 'ready', weather };
  } catch { return { status: 'unavailable' }; }
}
