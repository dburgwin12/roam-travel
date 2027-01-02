'use client';

import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { CalendarDays, Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, Droplets, MapPin, Moon, RefreshCw, Snowflake, Sun, Thermometer, CloudSunRain } from 'lucide-react';
import { loadTripWeather, weatherCondition, weatherTripDays, type WeatherResult, type WeatherIconKind } from '@/lib/trip-weather';

import { weatherPanelAfterSwipe, type WeatherPanel } from '@/lib/weather-swipe';

interface TripWeatherProps {
  destination: string;
  startDate?: string | null;
  endDate?: string | null;
}

function Icon({ kind, isDay = true, size = 27 }: { kind: WeatherIconKind; isDay?: boolean; size?: number }) {
  const props = { size, strokeWidth: 1.7, 'aria-hidden': true as const };
  if (kind === 'sun') return isDay ? <Sun {...props} /> : <Moon {...props} />;
  if (kind === 'partly') return isDay ? <CloudSun {...props} /> : <Cloud {...props} />;
  if (kind === 'fog') return <CloudFog {...props} />;
  if (kind === 'rain') return <CloudRain {...props} />;
  if (kind === 'snow') return <Snowflake {...props} />;
  if (kind === 'storm') return <CloudLightning {...props} />;
  return kind === 'cloud' ? <Cloud {...props} /> : <CloudSunRain {...props} />;
}

function formatDay(date: string, short = true): string {
  return new Intl.DateTimeFormat('en-US', { weekday: short ? 'short' : 'long', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));
}
function formatDate(date: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));
}
function temperature(value: number | null): string {
  return value === null ? '—' : `${Math.round(value)}°`;
}
function localWeatherTime(time: string): string {
  const [date, clock] = time.split('T');
  const [hour, minute] = clock.split(':').map(Number);
  const hour12 = hour % 12 || 12;
  return `${formatDate(date)}, ${hour12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'} local`;
}

export default function TripWeather({ destination, startDate, endDate }: TripWeatherProps) {
  const [result, setResult] = useState<WeatherResult | null>(null);
  const [resolvedDestination, setResolvedDestination] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selection,setSelection] = useState<{destination:string;panel:WeatherPanel}>({destination,panel:'today'});
  const activePanel=selection.destination===destination?selection.panel:'today';
  const panelId=useId();
  const gesture=useRef<{id:number;x:number;y:number}|null>(null);
  const selectPanel=(panel:WeatherPanel)=>setSelection({destination,panel});
  function startSwipe(e:PointerEvent<HTMLDivElement>){
    if(e.pointerType!=='touch'||!e.isPrimary||!window.matchMedia('(max-width:1024px)').matches)return;
    gesture.current={id:e.pointerId,x:e.clientX,y:e.clientY};
  }
  function finishSwipe(e:PointerEvent<HTMLDivElement>){
    const start=gesture.current;
    if(!start||start.id!==e.pointerId)return;
    gesture.current=null;
    if(!window.matchMedia('(max-width:1024px)').matches)return;
    selectPanel(weatherPanelAfterSwipe(activePanel,e.clientX-start.x,e.clientY-start.y));
  }
  const currentResult = resolvedDestination === destination ? result : null;

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    setLoading(true);
    void loadTripWeather(destination, controller.signal, attempt > 0).then(value => {
      if (!mounted) return;
      setResult(value);
      setResolvedDestination(destination);
      setLoading(false);
    });
    return () => { mounted = false; controller.abort(); };
  }, [destination, attempt]);

  const data = currentResult?.status === 'ready' ? currentResult.weather : null;
  const condition = data ? weatherCondition(data.current.code, data.current.isDay) : null;
  const trip = data ? weatherTripDays(data.days, startDate, endDate) : null;
  const location = data ? [...new Set([data.location.name, data.location.region, data.location.country].filter(Boolean))].join(', ') : destination;

  return <section className="roam-weather" aria-labelledby="roam-weather-title" aria-busy={loading}>
    <div className="rw-heading">
      <div className="rw-titlewrap"><span className="rw-weatherMark"><CloudSun size={21} aria-hidden="true"/></span><div><span className="rw-kicker">WEATHER &amp; PLANNING</span><h2 id="roam-weather-title"><span className="rw-title-desktop">Today&apos;s weather</span><span className="rw-title-mobile">{activePanel==='today'?'Today’s weather':'Weekly forecast'}</span></h2></div></div>
      <button type="button" className="rw-refresh" aria-label="Refresh destination weather" onClick={() => setAttempt(previous => previous + 1)} disabled={loading}><RefreshCw size={17}/><span>{loading ? 'Loading' : 'Refresh'}</span></button>
    </div>
    {loading && !data ? <div className="rw-empty" role="status"><CloudSunRain size={30}/><strong>Checking the weather in your destination…</strong><span>Retrieving current conditions and the forecast.</span></div> : data && condition && trip ? <>
      <div className="rw-panel-selector" role="group" aria-label="Weather view">
        <button type="button" aria-pressed={activePanel==='today'} aria-controls={panelId+'-today'} onClick={()=>selectPanel('today')}>Today</button>
        <button type="button" aria-pressed={activePanel==='weekly'} aria-controls={panelId+'-weekly'} onClick={()=>selectPanel('weekly')}>{data.days.length}-day forecast</button>
      </div>
      <div className="rw-panel-area" onPointerDown={startSwipe} onPointerUp={finishSwipe}
        onPointerCancel={()=>{gesture.current=null;}} onPointerLeave={()=>{gesture.current=null;}}>
      <div id={panelId+'-today'} className={'rw-weather-panel'+(activePanel==='today'?' rw-panel-active':'')} aria-label="Current weather">
      <div className="rw-current">
        <div className="rw-currentText">
          <p className="rw-location"><MapPin size={15}/>{location}</p>
          <div className="rw-temperature">{temperature(data.current.temperature)}<small>F</small></div>
          <p className="rw-condition">{condition.label}</p>
          <div className="rw-currentFacts">
            {data.current.feelsLike !== null && <span><Thermometer size={16}/> Feels like {temperature(data.current.feelsLike)}F</span>}
            {data.current.humidity !== null && <span><Droplets size={16}/> {Math.round(data.current.humidity)}% humidity</span>}
          </div>
        </div>
        <div className="rw-currentArt"><Icon kind={condition.icon} isDay={data.current.isDay} size={75}/><span>Current conditions</span></div>
      </div>
      </div>
      <div id={panelId+'-weekly'} className={'rw-weather-panel'+(activePanel==='weekly'?' rw-panel-active':'')} aria-label="Weekly forecast">
      <div className="rw-forecastHeader"><div><h3>{data.days.length}-day forecast</h3><span>{formatDate(data.days[0].date)} – {formatDate(data.days[data.days.length-1].date)} · °F</span></div>{trip.tripDays.length > 0 && <span className="rw-tripLegend"><CalendarDays size={14}/> Trip day</span>}</div>
      <div className="rw-days" aria-label="Daily forecast">
        {data.days.map((day, index) => {
          const weather = weatherCondition(day.code);
          const isTrip = trip.tripDays.includes(day.date);
          return <article key={day.date} className={'rw-day' + (isTrip ? ' rw-tripDay' : '')} aria-label={`${formatDay(day.date, false)}, ${formatDate(day.date)}, ${weather.label}, high ${temperature(day.high)}, low ${temperature(day.low)}${day.rain !== null ? `, ${Math.round(day.rain)} percent chance of precipitation` : ''}${isTrip ? ', trip day' : ''}`}>
            <strong>{index === 0 ? 'Today' : formatDay(day.date)}</strong><small>{formatDate(day.date)}</small>
            <Icon kind={weather.icon} size={28}/>
            <span className="rw-highLow"><b>{temperature(day.high)}</b> <span>{temperature(day.low)}</span></span>
            <span className="rw-rain"><Droplets size={13}/>{day.rain === null ? '—' : `${Math.round(day.rain)}%`}</span>
            {isTrip && <span className="rw-tripMini">Trip</span>}
          </article>;
        })}
      </div>
      {trip.coverage === 'outside' ? <p className="rw-dateNotice"><CalendarDays size={17}/><span><strong>Trip dates are outside forecast range.</strong> This shows the current week only. Check back closer to your trip for travel-day weather.</span></p>
      : trip.coverage === 'partial' ? <p className="rw-dateNotice"><CalendarDays size={17}/><span><strong>Some trip days are in the forecast.</strong> We highlighted available travel days; dates beyond this week will appear closer to departure.</span></p>
      : trip.coverage === 'within' ? <p className="rw-dateNotice"><CalendarDays size={17}/><span><strong>Your trip days are highlighted.</strong> Forecasts can change, so refresh closer to departure.</span></p>
      : <p className="rw-note">Add your trip dates to highlight travel days when they enter the forecast range.</p>}
      </div>
      </div>
      <div className="rw-source"><span>Conditions as of: {localWeatherTime(data.current.time)} · Forecast, not a guarantee.</span><span>Weather by <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · Location: <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a></span></div>
    </> : <div className="rw-empty" role="status"><CloudSunRain size={30}/><strong>{currentResult?.status === 'ambiguous' ? 'We found more than one matching city.' : currentResult?.status === 'not_found' || currentResult?.status === 'invalid' ? 'Add a clear destination to see the weather.' : 'Weather is temporarily unavailable.'}</strong><span>{currentResult?.status === 'ambiguous' || currentResult?.status === 'not_found' || currentResult?.status === 'invalid' ? 'Use the city and country (or city, region, country) in your trip settings. We won’t guess which city you mean.' : 'We couldn’t retrieve a reliable forecast just now. Refresh to try again.'}</span></div>}

    <style jsx global>{`
      .roam-weather { container-type:inline-size; --rw-teal:#174c43; --rw-muted:#67796e; width:100%; min-width:0; background:#fff; color:#213d34; border:1px solid #e3e7dd; border-radius:20px; padding:22px; box-shadow:0 6px 20px #193d3310; }
      .roam-weather .rw-heading,.roam-weather .rw-titlewrap { display:flex; align-items:center; gap:11px; min-width:0; }
      .roam-weather .rw-heading { justify-content:space-between; margin-bottom:18px; }
      .roam-weather .rw-weatherMark { width:43px;height:43px;background:#e6efe5;color:var(--rw-teal);border-radius:13px;display:grid;place-items:center;flex-shrink:0; }
      .roam-weather .rw-kicker { display:block;font-size:9px;line-height:1.35;letter-spacing:1.2px;font-weight:700;color:#a16f3e; }
      .roam-weather h2,.roam-weather h3 { font-family:'Playfair Display',Georgia,serif;font-weight:500;margin:3px 0 0;line-height:1.2;color:#213d34; }
      .roam-weather h2 { font-size:27px; }
      .roam-weather h3 { font-size:21px; }
      .roam-weather .rw-refresh { display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid #e3e7dd;background:#fff;color:var(--rw-teal);font:inherit;font-size:12px;font-weight:700;border-radius:10px;padding:8px 11px;min-height:40px;min-width:40px;cursor:pointer;flex-shrink:0; }
      .roam-weather .rw-refresh:hover:not(:disabled) { background:#eff4ef; }
      .roam-weather .rw-refresh:disabled { opacity:.65;cursor:wait; }
      .roam-weather .rw-current { padding:22px 23px;display:flex;align-items:center;justify-content:space-between;gap:20px;min-height:172px;background:radial-gradient(ellipse at 85% 0%,#bcdec3aa,transparent 62%),linear-gradient(113deg,#174a40,#438274);border-radius:16px;color:white; }
      .roam-weather .rw-currentText { min-width:0; }
      .roam-weather .rw-location { font-size:12px;display:flex;align-items:flex-start;gap:5px;margin:0 0 8px;color:#f0faee;overflow-wrap:anywhere; }
      .roam-weather .rw-location svg { flex-shrink:0;margin-top:1px; }
      .roam-weather .rw-temperature { font-size:49px;font-weight:600;letter-spacing:-2px;line-height:1.05;white-space:nowrap; }
      .roam-weather .rw-temperature small { font-size:19px;font-weight:400;letter-spacing:0;color:#e9f4eb;margin-left:2px; }
      .roam-weather .rw-condition { font-size:15px;margin:7px 0 11px;font-weight:600; }
      .roam-weather .rw-currentFacts { display:flex;gap:8px 14px;flex-wrap:wrap;font-size:11px;color:#e3f0e8; }
      .roam-weather .rw-currentFacts span { display:flex;align-items:center;gap:5px;white-space:nowrap; }
      .roam-weather .rw-currentArt { display:flex;align-items:center;flex-direction:column;gap:7px;color:#f5d39b;flex-shrink:0; }
      .roam-weather .rw-currentArt span { font-size:10px;color:#f4faef; }
      .roam-weather .rw-forecastHeader { display:flex;align-items:center;justify-content:space-between;gap:8px;margin:20px 0 12px; }
      .roam-weather .rw-forecastHeader>div span,.roam-weather .rw-source,.roam-weather .rw-note { font-size:11px;color:var(--rw-muted); }
      .roam-weather .rw-tripLegend { color:var(--rw-teal);background:#e7f1e5;border:1px solid #c9dbc7;border-radius:20px;padding:5px 8px;display:flex;gap:4px;align-items:center;font-size:10px;white-space:nowrap; }
      .roam-weather .rw-days { display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:7px; }
      .roam-weather .rw-day { min-width:0;display:flex;flex-direction:column;align-items:center;gap:6px;background:#fafbf7;border:1px solid #e7ebe0;border-radius:11px;padding:12px 3px 9px;color:#2a563f;text-align:center; }
      .roam-weather .rw-day>strong { font-size:12px;white-space:nowrap; }
      .roam-weather .rw-day>small { font-size:10px;color:var(--rw-muted);white-space:nowrap; }
      .roam-weather .rw-day>svg { color:#ae8244;margin:3px 0; }
      .roam-weather .rw-highLow { display:flex;align-items:center;gap:3px;font-size:13px;white-space:nowrap; }
      .roam-weather .rw-highLow>span { font-size:11px;color:var(--rw-muted); }
      .roam-weather .rw-rain { color:#5e7880;display:inline-flex;gap:3px;align-items:center;font-size:10px;white-space:nowrap; }
      .roam-weather .rw-tripDay { background:#eaf3e8;border-color:#7aaf89; }
      .roam-weather .rw-tripMini { margin-top:1px;background:#d5ead7;border-radius:10px;padding:1px 6px;color:#21573c;font-size:9px;font-weight:700; }
      .roam-weather .rw-dateNotice { display:flex;align-items:flex-start;gap:9px;background:#eef4ed;border:1px solid #e0eadb;border-radius:11px;padding:11px 13px;margin:15px 0;color:#456455;font-size:12px;line-height:1.55; }
      .roam-weather .rw-dateNotice svg { flex-shrink:0;margin-top:1px;color:#3b7862; }
      .roam-weather .rw-dateNotice strong { color:#24533f; }
      .roam-weather .rw-note { margin:12px 0;line-height:1.5; }
      .roam-weather .rw-source { display:flex;flex-wrap:wrap;gap:5px 10px;justify-content:space-between;line-height:1.5; }
      .roam-weather .rw-source a { text-decoration:underline;color:#365f51;font-weight:600; }
      .roam-weather .rw-empty { min-height:140px;background:#f5f8f1;border-radius:13px;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:8px;text-align:center;padding:20px;color:var(--rw-muted);font-size:12px; }
      .roam-weather .rw-empty strong { color:var(--rw-teal);font-size:13px; }
      .roam-weather .rw-empty span { max-width:430px; }
      @container (max-width:550px) {
        .roam-weather .rw-days { grid-template-columns:repeat(4,minmax(0,1fr));gap:6px; }
      }
      .roam-weather .rw-panel-selector,.roam-weather .rw-title-mobile { display:none; }
      @media(max-width:1024px) {
        .roam-weather .rw-title-desktop { display:none; }
        .roam-weather .rw-title-mobile { display:inline; }
        .roam-weather .rw-panel-selector { display:flex;align-items:center;gap:4px;margin:0 0 12px;padding:4px;border:1px solid #e3e7dd;border-radius:12px;background:#f5f8f1; }
        .roam-weather .rw-panel-selector button { flex:1;min-height:44px;border:1px solid transparent;border-radius:9px;color:var(--rw-teal);background:transparent;font:inherit;font-size:12px;font-weight:700;cursor:pointer; }
        .roam-weather .rw-panel-selector button[aria-pressed="true"] { background:#fff;border-color:#ceddce;box-shadow:0 1px 4px #193d3310; }
        .roam-weather .rw-panel-selector button:focus-visible { outline:2px solid var(--rw-teal);outline-offset:2px; }
        .roam-weather .rw-panel-area { touch-action:pan-y pinch-zoom; }
        .roam-weather .rw-weather-panel { display:none; }
        .roam-weather .rw-weather-panel.rw-panel-active { display:block; }
        .roam-weather .rw-forecastHeader { margin:3px 0 12px; }
        .roam-weather .rw-source { margin-top:10px; }
      }
      @media(max-width:760px) {
        .roam-weather { padding:17px; }
        .roam-weather .rw-days { grid-template-columns:repeat(4,minmax(0,1fr));gap:6px; }
        .roam-weather .rw-current { padding:18px; }
      }
      @media(max-width:390px) {
        .roam-weather { padding:13px; }
        .roam-weather h2 { font-size:23px; }
        .roam-weather .rw-refresh span { display:none; }
        .roam-weather .rw-refresh { min-width:44px;min-height:44px; }
        .roam-weather .rw-currentArt>svg { width:53px;height:53px; }
        .roam-weather .rw-currentArt span { display:none; }
        .roam-weather .rw-current { gap:8px;min-height:146px;padding:15px; }
        .roam-weather .rw-currentFacts { flex-direction:column; }
        .roam-weather .rw-temperature { font-size:42px; }
        .roam-weather .rw-highLow { font-size:12px; }
        .roam-weather .rw-days { grid-template-columns:repeat(3,minmax(0,1fr)); }
      }
    `}</style>
  </section>;
}
