'use client';
import { useEffect, useState } from 'react';
import { Camera, Compass, House } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { safePhotoAttribution } from '@/lib/wikimedia-photo';
import { TRIP_PHOTOS_BUCKET } from '@/lib/trip-photos';

export default function TripPhoto({client,path,kind,alt,attribution}:{client:SupabaseClient;path:string|null;kind:'stay'|'activity';alt:string;attribution?:unknown}){
  const [image,setImage]=useState('');
  useEffect(()=>{
    if(!path)return;
    let active=true; let url='';
    void client.storage.from(TRIP_PHOTOS_BUCKET).download(path).then(({data,error})=>{
      if(active&&data&&!error){url=URL.createObjectURL(data);setImage(url);}
    });
    return()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[client,path]);
  const credit=safePhotoAttribution(attribution);
  // Authenticated local object URLs cannot be fetched by the Next image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  if(image&&path)return <div><div className="travel-card-photo"><img src={image} alt={alt}/></div>{credit&&<p className="travel-photo-credit">{credit.title} by {credit.artist} · <a href={credit.source} target="_blank" rel="noreferrer">Wikimedia Commons</a> · <a href={credit.licenseUrl} target="_blank" rel="noreferrer">{credit.license}</a> · resized by Roam{credit.license.startsWith('CC BY-SA')?' (same license)':''}</p>}</div>;
  return <div className={'travel-card-photo travel-photo-placeholder '+kind}>{kind==='stay'?<House size={38}/>:<Compass size={38}/>}<span><Camera size={13}/> {path?'Photo unavailable':'Photo not yet added'}</span></div>;
}
