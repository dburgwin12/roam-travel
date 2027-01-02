'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GroupTrip } from '@/types/trips';
import { CARTAGENA_COVER_ATTRIBUTION, coverMatchesDestination, isCartagenaColombiaDestination, safeCoverAttribution, validTripCoverPath, type CoverAttribution } from '@/lib/destination-cover-core';
import {bundledAreaCover,isBundledAreaCoverUrl} from '@/lib/destination-area-covers';
import { TRIP_PHOTOS_BUCKET } from '@/lib/trip-photos';
import './trip-cover.css';

export interface TripCoverView {
  imageUrl:string|null;
  fallback:'cartagena'|'neutral';
  attribution:CoverAttribution|null;
  loading:boolean;
  staleAutomatic:boolean;
}

/** Never render a previous trip/user's private object URL while a new path
 * loads. Attribution matches the image that actually rendered. */
export function useTripCover(client:SupabaseClient|null,trip?:GroupTrip|null,userId?:string|null):TripCoverView {
  const staleAutomatic=Boolean(trip&&!coverMatchesDestination(trip));
  const fallback=trip?.cover_mode!=='none'&&trip&&isCartagenaColombiaDestination(trip.destination)?'cartagena':'neutral';
  const path=trip&&trip.cover_mode!=='none'&&!staleAutomatic&&validTripCoverPath(trip.cover_image_path,trip.id,trip.owner_id)?trip.cover_image_path:null;
  const key=path&&userId?userId+':'+path:'';
  const [loaded,setLoaded]=useState<{key:string;url:string|null}>({key:'',url:null});

  useEffect(()=>{
    if(!client||!path||!key)return;
    let active=true;let url='';
    void client.storage.from(TRIP_PHOTOS_BUCKET).download(path).then(({data,error})=>{
      if(!active)return;
      if(!error&&data&&['image/jpeg','image/png','image/webp'].includes(data.type)&&data.size<=3*1024*1024){
        url=URL.createObjectURL(data);setLoaded({key,url});
      }else setLoaded({key,url:null});
    }).catch(()=>{if(active)setLoaded({key,url:null});});
    return()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[client,path,key]);

  const privateUrl=key&&loaded.key===key?loaded.url:null;
  const bundled=trip&&trip.cover_mode!=='none'&&trip.cover_mode!=='manual'?bundledAreaCover(trip.destination):null;
  const imageUrl=privateUrl??bundled?.url??null;
  return {
    imageUrl,
    fallback,
    attribution:privateUrl?safeCoverAttribution(trip?.cover_photo_attribution):bundled?.attribution??(fallback==='cartagena'?CARTAGENA_COVER_ATTRIBUTION:null),
    loading:Boolean(key&&loaded.key!==key),
    staleAutomatic,
  };
}

export function tripCoverBackground(imageUrl:string|null|undefined,variant:'hero'|'card'='hero'):CSSProperties|undefined{
  if(!imageUrl||(!imageUrl.startsWith('blob:')&&!isBundledAreaCoverUrl(imageUrl)))return undefined;
  return {backgroundImage:`${variant==='hero'?'linear-gradient(105deg,#123b34e3 0%,#20594e8c 60%,#20594e38)':'linear-gradient(180deg,#142d2b35,transparent)'},url("${imageUrl}")`,backgroundSize:'cover',backgroundPosition:'center 52%'};
}

export function TripCoverCredit({cover,className=''}:{cover:TripCoverView;className?:string}){
  const credit=cover.attribution;
  if(!credit)return null;
  return <small className={`roam-cover-credit ${className}`}><a href={credit.source} target="_blank" rel="noopener noreferrer">{credit.title}</a> · {credit.artist} · <a href={credit.licenseUrl} target="_blank" rel="noopener noreferrer">{credit.license}</a> · Wikimedia Commons · resized by Roam{credit.license.startsWith('CC BY-SA')?' (same license)':''}</small>;
}
