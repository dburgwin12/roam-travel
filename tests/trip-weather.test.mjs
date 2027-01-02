import test from 'node:test';
import assert from 'node:assert/strict';
import { weatherLocationQuery, geocodingWeatherUrl, resolveWeatherLocation, forecastWeatherUrl, parseWeatherForecast, weatherTripDays, weatherCondition, loadTripWeather } from '../src/lib/trip-weather.ts';

const city = { name: 'Cartagena', country: 'Colombia', country_code: 'CO', admin1: 'Departamento de Bolívar', admin2: 'Cartagena de Indias', feature_code: 'PPLA', population: 914552, latitude: 10.39817, longitude: -75.49328 };
const villages = [
  { ...city, admin1: 'Magdalena Department', feature_code: 'PPL', population: undefined, latitude: 10.33482, longitude: -74.13337 },
  { ...city, admin1: 'Norte de Santander Department', feature_code: 'PPL', population: 4, latitude: 8.54119, longitude: -73.36782 },
];
const spain = { ...city, country: 'Spain', country_code: 'ES', admin1: 'Murcia', feature_code: 'PPLA3', population: 211286, latitude: 37.60197, longitude: -0.98397 };
const location = { name: 'Cartagena', country: 'Colombia', region: 'Departamento de Bolívar', latitude: 10.39817, longitude: -75.49328 };
const dates = ['2027-01-01','2027-01-02','2027-01-03','2027-01-04','2027-01-05','2027-01-06','2027-01-07'];
function sample() {
  return {
    timezone: 'America/Bogota',
    current: { time: '2027-01-01T22:30', temperature_2m: 81.0, apparent_temperature: 87.9, weather_code: 1, is_day: 0, relative_humidity_2m: 85 },
    current_units: { temperature_2m: '°F', apparent_temperature: '°F', relative_humidity_2m: '%' },
    daily: { time: [...dates], weather_code: [51, 51, 51, 51, 51, 3, 51], temperature_2m_max: [89.9, 94.5, 93.7, 92.9, 90.6, 92.4, 91.5], temperature_2m_min: [79.9, 79.2, 79.9, 79.8, 79.5, 79.2, 78.5], precipitation_probability_max: [43, 76, 64, 84, 73, 71, 73] },
    daily_units: { temperature_2m_max: '°F', temperature_2m_min: '°F', precipitation_probability_max: '%' },
  };
}

test('city queries are bounded and reject likely private or arbitrary destinations', () => {
  assert.deepEqual(weatherLocationQuery('Cartagena, Bolívar, Colombia'), { city: 'Cartagena', qualifier: 'Colombia', region: 'Bolívar' });
  assert.deepEqual(weatherLocationQuery('Dallas, TX'), { city: 'Dallas', qualifier: 'TX' });
  for (const input of ['https://example.com/trips/private', '123 Main St, Dallas, Texas', 'private@example.com', 'City\nCountry', 'Cartagena, Country, Extra, Extra', 'A'.repeat(121), 'A']) assert.equal(weatherLocationQuery(input), null, input);
});

test('exact country-qualified administrative city distinguished from rural settlements without picking Spain', () => {
  assert.deepEqual(resolveWeatherLocation({city:'Cartagena',qualifier:'Colombia'}, {results:[spain, ...villages, city]}), { status:'resolved', location });
  assert.deepEqual(resolveWeatherLocation({city:'Cartagena',qualifier:'Colombia',region:'Bolívar'}, {results:[spain, ...villages, city]}), { status:'resolved', location });
  assert.deepEqual(resolveWeatherLocation({city:'Cartagena'}, {results:[spain, ...villages, city]}), { status:'ambiguous' });
  assert.deepEqual(resolveWeatherLocation({city:'Cartagena',qualifier:'Colombia'}, {results:[city, {...city, admin1:'Another Department', latitude:12, longitude:-72}]}), { status:'ambiguous' });
  assert.deepEqual(resolveWeatherLocation({city:'Cartagen'}, {results:[city]}), { status:'not_found' });
  assert.deepEqual(resolveWeatherLocation({city:'Cartagena',qualifier:'France'}, {results:[city]}), { status:'not_found' });
});

test('requests only weather/geocoding allowlisted endpoints with explicit Fahrenheit and seven days', () => {
  const geo = new URL(geocodingWeatherUrl({city:'Cartagena',qualifier:'Colombia'}));
  assert.equal(geo.origin,'https://geocoding-api.open-meteo.com');
  assert.equal(geo.pathname,'/v1/search');
  assert.equal(geo.searchParams.get('name'),'Cartagena, Colombia');
  const forecast = new URL(forecastWeatherUrl(location));
  assert.equal(forecast.origin,'https://api.open-meteo.com');
  assert.equal(forecast.pathname,'/v1/forecast');
  assert.equal(forecast.searchParams.get('forecast_days'),'7');
  assert.equal(forecast.searchParams.get('temperature_unit'),'fahrenheit');
  assert.equal(forecast.searchParams.get('timezone'),'auto');
  assert.ok(!forecast.searchParams.has('start_date'));
  assert.ok(!forecast.searchParams.has('apikey'));
});

test('current local model conditions and seven days are correctly parsed; wrong units rejected', () => {
  const result = parseWeatherForecast(location, sample());
  assert.equal(result.current.temperature,81);
  assert.equal(result.current.isDay,false);
  assert.equal(result.current.humidity,85);
  assert.equal(result.days.length,7);
  assert.deepEqual(result.days[1],{date:'2027-01-02',code:51,high:94.5,low:79.2,rain:76});
  const wrongUnits = sample(); wrongUnits.current_units.temperature_2m = '°C';
  assert.equal(parseWeatherForecast(location,wrongUnits), null);
  const wrongDates = sample(); wrongDates.daily.time[0]='2027-01-02';
  assert.equal(parseWeatherForecast(location,wrongDates), null);
  const missingValue = sample(); missingValue.daily.precipitation_probability_max[0]=null;
  assert.equal(parseWeatherForecast(location,missingValue).days[0].rain,null);
});

test('highlight in-range trip days only; partial/future/past dates remain honest', () => {
  const days = dates.map(date=>({date}));
  assert.deepEqual(weatherTripDays(days,'2027-01-03','2027-01-05'), {coverage:'within',tripDays:dates.slice(2,5)});
  assert.deepEqual(weatherTripDays(days,'2027-01-05','2027-01-12'), {coverage:'partial',tripDays:dates.slice(4)});
  assert.deepEqual(weatherTripDays(days,'2027-06-10','2027-06-17'), {coverage:'outside',tripDays:[]});
  assert.deepEqual(weatherTripDays(days,'2026-12-20','2026-12-22'), {coverage:'outside',tripDays:[]});
  assert.deepEqual(weatherTripDays(days,'2027-01-02'), {coverage:'within',tripDays:['2027-01-02']});
  assert.deepEqual(weatherTripDays(days,null,null), {coverage:'no_dates',tripDays:[]});
});

test('documented WMO codes map to accessible conditions without invented category', () => {
  assert.deepEqual(weatherCondition(0,false),{label:'Clear night',icon:'sun'});
  assert.deepEqual(weatherCondition(51),{label:'Drizzle',icon:'rain'});
  assert.deepEqual(weatherCondition(95),{label:'Thunderstorms',icon:'storm'});
  assert.deepEqual(weatherCondition(null),{label:'Conditions unavailable',icon:'unknown'});
});

test('weather load uses public fixed providers, no credentials, no redirects; caching avoids repeated calls', async (t) => {
  let calls=0;
  const mock=t.mock.method(globalThis,'fetch', async (input,options) => {
    calls++;
    const url=new URL(input);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.ok(options.signal instanceof AbortSignal);
    if (url.hostname==='geocoding-api.open-meteo.com') return new Response(JSON.stringify({results:[city,...villages]}));
    assert.equal(url.hostname,'api.open-meteo.com');
    return new Response(JSON.stringify(sample()));
  });
  assert.equal((await loadTripWeather('Cartagena, Colombia',undefined,true)).status,'ready');
  assert.equal(calls,2);
  assert.equal((await loadTripWeather('Cartagena, Colombia')).status,'ready');
  assert.equal(calls,2);
  assert.deepEqual(await loadTripWeather('https://example.com/reservation/private'), {status:'invalid'});
  assert.equal(calls,2);
  mock.mock.mockImplementation(async () => { throw new Error('Offline'); });
  assert.deepEqual(await loadTripWeather('City, Country',undefined,true), {status:'unavailable'});
});
