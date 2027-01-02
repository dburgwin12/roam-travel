'use client';
import { useId } from 'react';
import type { TripCityStop } from '@/types/trips';
export interface ActivityScheduleFieldsProps {
  city:string;start:string;end:string;date:string;
  onCity:(value:string)=>void;onStart:(value:string)=>void;onEnd:(value:string)=>void;
  cityStops?:TripCityStop[];disabled?:boolean;
}
export default function ActivityScheduleFields({city,start,end,date,onCity,onStart,onEnd,cityStops=[],disabled=false}:ActivityScheduleFieldsProps){
  const listId=useId();
  return <div className="activity-schedule-fields">
    <label className="travel-field">City or stop (optional)<input list={listId} value={city} onChange={e=>onCity(e.target.value)} disabled={disabled} maxLength={200} placeholder="Tokyo, Japan"/></label>
    <datalist id={listId}>{[...new Set(cityStops.map(s=>s.city))].map(option=><option key={option} value={option}/>)}</datalist>
    <div className="travel-fields-two">
      <label className="travel-field">Start time (local)<input type="time" value={start} disabled={disabled||!date} onChange={e=>{onStart(e.target.value);if(!e.target.value)onEnd('');}}/></label>
      <label className="travel-field">End time (local, optional)<input type="time" value={end} disabled={disabled||!date||!start} min={start||undefined} onChange={e=>onEnd(e.target.value)}/></label>
    </div>
    <p className="travel-hint">Choose a date first. Times are local to the activity location, not your device timezone. Parallel plans are welcome.</p>
  </div>;
}
