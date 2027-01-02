'use client';

import { ArrowDown, ArrowUp, MapPin, Plus, X } from 'lucide-react';
import DestinationField from '@/components/DestinationField';
import { MAX_CITY_STOPS, moveCityStop, type TripCityStop } from '@/lib/trip-city-stops';
import './city-stops.css';

interface Props {
  id:string;
  stops:TripCityStop[];
  onChange:(stops:TripCityStop[])=>void;
  disabled?:boolean;
}
export default function CityStops({id,stops,onChange,disabled=false}:Props){
  function patch(index:number,change:Partial<TripCityStop>){
    onChange(stops.map((stop,i)=>i===index?{...stop,...change}:stop));
  }
  return <fieldset className="roam-city-stops">
    <legend>City stops <small>(optional)</small></legend>
    <p>Visiting multiple cities or countries? Add them in your planned order. Dates can be decided later.</p>
    {stops.map((stop,index)=><article className="roam-city-stop" key={stop.id}>
      <div className="roam-city-stop-top"><span><MapPin size={15}/> Stop {index+1}</span><div className="roam-city-stop-actions">
        <button type="button" aria-label={'Move stop '+(index+1)+' earlier'} disabled={disabled||index===0} onClick={()=>onChange(moveCityStop(stops,index,-1))}><ArrowUp size={16}/></button>
        <button type="button" aria-label={'Move stop '+(index+1)+' later'} disabled={disabled||index===stops.length-1} onClick={()=>onChange(moveCityStop(stops,index,1))}><ArrowDown size={16}/></button>
        <button type="button" aria-label={'Remove stop '+(index+1)} disabled={disabled} onClick={()=>onChange(stops.filter(s=>s.id!==stop.id))}><X size={16}/></button>
      </div></div>
      <DestinationField id={id+'-'+stop.id} label={'City '+(index+1)} required value={stop.city} disabled={disabled} onChange={value=>patch(index,{city:value})}/>
      <div className="roam-city-stop-dates">
        <label>Arrival <input type="date" aria-label={'Arrival for stop '+(index+1)} disabled={disabled} value={stop.start_date??''} onChange={event=>patch(index,{start_date:event.target.value||null})}/></label>
        <label>Departure <input type="date" aria-label={'Departure for stop '+(index+1)} min={stop.start_date??undefined} disabled={disabled} value={stop.end_date??''} onChange={event=>patch(index,{end_date:event.target.value||null})}/></label>
      </div>
    </article>)}
    <button type="button" className="roam-city-add" disabled={disabled||stops.length>=MAX_CITY_STOPS} onClick={()=>onChange([...stops,{id:crypto.randomUUID(),city:'',start_date:null,end_date:null}])}><Plus size={16}/> Add a city stop</button>
  </fieldset>;
}

function dateLabel(value:string|null){
  if(!value)return 'Date TBD';
  return new Date(value+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'});
}

export function TripCityRoute({stops,onEdit}: {stops:TripCityStop[];onEdit?:()=>void}){
  if(!stops.length)return null;
  return <section className="roam-route-summary" aria-label="Trip route">
    <div className="roam-route-heading"><div><span className="roam-eyebrow">THE ROUTE</span><h3>Your city stops</h3></div>{onEdit&&<button type="button" className="travel-secondary" onClick={onEdit}>Edit route</button>}</div>
    <ol>{stops.map((stop,index)=><li key={stop.id}><span className="roam-route-number">{index+1}</span><div><strong>{stop.city}</strong><small>{stop.start_date||stop.end_date?dateLabel(stop.start_date)+' – '+dateLabel(stop.end_date):'Dates to be decided'}</small></div></li>)}</ol>
  </section>;
}
