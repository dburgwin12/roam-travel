'use client';
import { useEffect, useState } from 'react';
import { Camera, Compass, House } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { TRIP_PHOTOS_BUCKET } from '@/lib/trip-photos';

export default function TripPhoto({client,path,kind,alt}:{client:SupabaseClient;path:string|null;kind:'stay'|'activity';alt:string}){
  const [image,setImage]=useState('');
  useEffect(()=>{
    if(!path)return;
    let active=true; let url='';
    void client.storage.from(TRIP_PHOTOS_BUCKET).download(path).then(({data,error})=>{
      if(active&&data&&!error){url=URL.createObjectURL(data);setImage(url);}
    });
    return()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[client,path]);
  // Authenticated local object URLs cannot be fetched by the Next image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  if(image&&path)return <div className="travel-card-photo"><img src={image} alt={alt}/></div>;
  return <div className={'travel-card-photo travel-photo-placeholder '+kind}>{kind==='stay'?<House size={38}/>:<Compass size={38}/>}<span><Camera size={13}/> {path?'Photo unavailable':'Photo not yet added'}</span></div>;
}
