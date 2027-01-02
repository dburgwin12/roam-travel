'use client';

import { useRef,useState } from 'react';
import { Camera, ImagePlus, Sparkles, Trash2 } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GroupTrip } from '@/types/trips';
import { findAndSaveTripCover, removeTripCover, saveManualTripCover } from '@/lib/destination-cover';
import type { DestinationCity } from '@/lib/destination-cover-core';
import { TripCoverCredit,tripCoverBackground,useTripCover } from './TripCover';

interface Props{client:SupabaseClient;trip:GroupTrip;selectedCity?:DestinationCity|null;onSaved:(trip:GroupTrip)=>void;}

export default function TripCoverSettings({client,trip,selectedCity,onSaved}:Props){
  const input=useRef<HTMLInputElement>(null);
  const running=useRef(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const cover=useTripCover(client,trip,trip.owner_id);
  async function run(action:()=>Promise<GroupTrip|null>,success:string){
    if(running.current)return;
    running.current=true;setBusy(true);setMessage('Working on your cover…');
    try{
      const updated=await action();
      if(updated){onSaved(updated);setMessage(success);}
      else setMessage('No verified licensed photo was found for this destination. Your existing selection is preserved. You can upload your own photo or retry.');
    }catch(error){
      setMessage(error&&typeof error==='object'&&'message' in error?String(error.message):'Could not update the cover. Your existing selection is preserved.');
    }finally{running.current=false;setBusy(false);}
  }
  return <section className="panel roam-cover-settings" id="trip-cover-settings" aria-labelledby="trip-cover-heading">
    <div><h2 id="trip-cover-heading">Trip cover photo</h2><p className="rcv-note">Only the owner can change the cover. Choose a licensed photo for the saved destination, or upload a photo you have permission to share.</p></div>
    <div className={'rcv-preview'+(cover.fallback==='cartagena'?' rcv-cartagena':'')} style={tripCoverBackground(cover.imageUrl,'card')}>
      <strong><Camera size={18}/>{cover.loading?'Loading saved photo…':cover.imageUrl?'Current trip cover':cover.fallback==='cartagena'?'Cartagena fallback photo':'Neutral cover'}</strong>
    </div>
    <TripCoverCredit cover={cover} className="rcv-credit"/>
    {cover.staleAutomatic&&<p className="rcv-note">The automatic photo saved for {trip.cover_destination} is retained but hidden because the destination changed. Refresh it for {trip.destination}, or upload a different cover.</p>}
    <div className="rcv-actions">
      <button type="button" className="rcv-primary" disabled={busy} onClick={()=>void run(()=>findAndSaveTripCover(client,trip,trip.owner_id,selectedCity,setMessage),'Destination photo saved.')}><Sparkles size={17}/> Find destination photo</button>
      <button type="button" disabled={busy} onClick={()=>input.current?.click()}><ImagePlus size={17}/> Upload your own</button>
      {(trip.cover_image_path||trip.cover_mode!=='none')&&<button type="button" disabled={busy} onClick={()=>void run(()=>removeTripCover(client,trip,trip.owner_id),'Cover removed. A neutral graphic will be shown.')}><Trash2 size={16}/> Remove cover</button>}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Upload trip cover photo" hidden disabled={busy} onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void run(()=>saveManualTripCover(client,trip,trip.owner_id,file),'Your cover photo is saved.');}}/>
    </div>
    <p className="rcv-note">Save any destination changes in Official trip settings before finding a new photo. Your manual cover stays selected until you change it.</p>
    {message&&<p className="rcv-status" role="status">{message}</p>}
  </section>;
}
