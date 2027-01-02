import type { SupabaseClient } from '@supabase/supabase-js';
import type { GroupTrip } from '@/types/trips';
import {
  cityFromGeocode, citySearchRequest, parseCitySuggestions, destinationLabel, normalizeDestination,
  cityWikiRequest, verifiedCityPage, commonsCityRequest, licensedCityPhoto, validTripCoverPath,
  type DestinationCity, type CoverAttribution,
} from './destination-cover-core';
import { exactDestinationArea,areaLandscapeRequest,areaLandscapeCandidates } from './destination-areas';
import { bundledAreaCover } from './destination-area-covers';
import { weatherLocationQuery, geocodingWeatherUrl, resolveWeatherLocation } from './trip-weather';
import { prepareTripPhoto, removeTripPhoto, TRIP_PHOTOS_BUCKET } from './trip-photos';

const MAX_JSON=180_000,MAX_IMAGE=8*1024*1024;
const WIKI_AGENT='RoamTravelCover/1.0 (https://github.com/dburgwin12/roam-travel)';

async function readBounded(response:Response,limit:number):Promise<Uint8Array<ArrayBuffer>[]|null>{
  if(!response.ok||!response.body||Number(response.headers.get('content-length')||0)>limit)return null;
  const reader=response.body.getReader(); const chunks:Uint8Array<ArrayBuffer>[]=[];let length=0;
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>limit){await reader.cancel();return null;}chunks.push(new Uint8Array(value));}
  return chunks;
}
async function officialJson(url:URL,signal:AbortSignal):Promise<unknown>{
  if(!['https://geocoding-api.open-meteo.com','https://en.wikipedia.org','https://commons.wikimedia.org'].includes(url.origin))return null;
  const wiki=url.origin.endsWith('wikipedia.org')||url.origin.endsWith('wikimedia.org');
  const response=await fetch(url.href,{method:'GET',mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal,
    ...(wiki?{headers:{'Api-User-Agent':WIKI_AGENT}}:{})});
  const chunks=await readBounded(response,MAX_JSON);if(!chunks)return null;
  const decoder=new TextDecoder();return JSON.parse(chunks.map(chunk=>decoder.decode(chunk,{stream:true})).join('')+decoder.decode());
}
async function withTimeout<T>(fn:(signal:AbortSignal)=>Promise<T>,timeout:number,signal?:AbortSignal):Promise<T>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
  const abort=()=>controller.abort();if(signal?.aborted)controller.abort();signal?.addEventListener('abort',abort,{once:true});
  try{return await fn(controller.signal);}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
/** A user-typed city query only; no trip IDs, names, emails, bookings, or dates. */
export async function searchDestinationCities(input:string,signal?:AbortSignal):Promise<DestinationCity[]>{
  const request=citySearchRequest(input);if(!request)return [];
  try{return await withTimeout(async inner=>parseCitySuggestions(input,await officialJson(request,inner)),6000,signal);}
  catch{return [];}
}
export async function getLicensedDestinationCover(destination:string,preferred?:DestinationCity|null,signal?:AbortSignal):Promise<{file:File;attribution:CoverAttribution;city:DestinationCity|null}|null>{
  try{
    return await withTimeout(async inner=>{
      let city:DestinationCity|null=null;
      const area=exactDestinationArea(destination);
      const bundled=bundledAreaCover(destination);
      if(bundled){
        const response=await fetch(bundled.url,{method:'GET',credentials:'omit',redirect:'error',signal:inner});
        const chunks=await readBounded(response,MAX_IMAGE);
        if(chunks?.length&&response.headers.get('content-type')?.split(';')[0]==='image/jpeg')return {file:new File(chunks,'destination-cover.jpg',{type:'image/jpeg'}),attribution:bundled.attribution,city:null};
        // The official photo metadata remains available as fallback if the
        // bundled public asset could not be read.
      }
      let photo:ReturnType<typeof licensedCityPhoto>=null;
      if(area){
        const filenames=area.coverFile?[area.coverFile]:areaLandscapeCandidates(await officialJson(areaLandscapeRequest(area),inner));
        const results=await Promise.allSettled(filenames.slice(0,4).map(async filename=>{
          const request=commonsCityRequest(filename);return request?licensedCityPhoto(filename,await officialJson(request,inner)):null;
        }));
        photo=results.flatMap(result=>result.status==='fulfilled'&&result.value?[result.value]:[])[0]??null;
      }else{
        if(preferred&&normalizeDestination(destinationLabel(preferred))===normalizeDestination(destination))city=preferred;
        else{
          const query=weatherLocationQuery(destination);if(!query)return null;
          const data=await officialJson(new URL(geocodingWeatherUrl(query)),inner);
          const resolved=resolveWeatherLocation(query,data);if(resolved.status!=='resolved')return null;
          const rows=(data as {results?:unknown[]}|null)?.results;
          if(!Array.isArray(rows))return null;
          const matched=rows.map(cityFromGeocode).find(candidate=>candidate&&candidate.latitude===resolved.location.latitude&&candidate.longitude===resolved.location.longitude&&candidate.country===resolved.location.country);
          if(!matched)return null;city=matched;
        }
        const page=verifiedCityPage(city,await officialJson(cityWikiRequest(city),inner));
        if(!page)return null;
        const commons=commonsCityRequest(page.filename);if(!commons)return null;
        photo=licensedCityPhoto(page.filename,await officialJson(commons,inner));
      }
      if(!photo)return null;
      // The Commons API returned a validated official image host/path. Tracking
      // query parameters are stripped before this bounded direct download.
      const r=await fetch(photo.url,{method:'GET',mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:inner});
      const mime=r.headers.get('content-type')?.split(';')[0];
      if(!mime||!['image/jpeg','image/png','image/webp'].includes(mime))return null;
      const chunks=await readBounded(r,MAX_IMAGE);if(!chunks?.length)return null;
      return {file:new File(chunks,'destination-cover.'+(mime==='image/jpeg'?'jpg':mime==='image/png'?'png':'webp'),{type:mime}),attribution:photo.attribution,city};
    },16000,signal);
  }catch{return null;}
}

type CoverUpdate={
  cover_image_path:string|null;
  cover_photo_attribution:CoverAttribution|null;
  cover_mode:'automatic'|'manual'|'none';
  cover_destination:string|null;
};
async function verifyOwner(client:SupabaseClient,trip:GroupTrip,userId:string):Promise<void>{
  if(userId!==trip.owner_id)throw new Error('Only the trip owner can change its cover.');
  const {data,error}=await client.auth.getUser();
  if(error||data.user?.id!==trip.owner_id)throw new Error('Only the trip owner can change its cover.');
}
async function readTrip(client:SupabaseClient,tripId:string):Promise<GroupTrip|null>{
  const {data,error}=await client.from('trips').select('*').eq('id',tripId).maybeSingle();
  if(error)throw error;
  return data as GroupTrip|null;
}
async function safeRemove(client:SupabaseClient,trip:GroupTrip,path:string|null|undefined){
  if(validTripCoverPath(path,trip.id,trip.owner_id))try{await removeTripPhoto(client,path);}catch{/* best-effort orphan cleanup; valid trip coverage is never rolled back */}
}
async function commitCover(client:SupabaseClient,trip:GroupTrip,update:CoverUpdate):Promise<GroupTrip>{
  // Protect explicitly selected covers and changed destinations across tabs.
  let query=client.from('trips').update(update).eq('id',trip.id).eq('owner_id',trip.owner_id)
    .eq('destination',trip.destination).eq('cover_mode',trip.cover_mode??'default');
  query=trip.cover_image_path?query.eq('cover_image_path',trip.cover_image_path):query.is('cover_image_path',null);
  const {data,error}=await query.select('*').maybeSingle();
  if(!error&&data)return data as GroupTrip;
  // Network failure may occur after DB commit. Never remove an uploaded
  // object until a fresh read proves it isn't the trip's selected cover.
  let current:GroupTrip|null;
  try{current=await readTrip(client,trip.id);}catch{throw new Error('Could not verify whether the cover saved. Reload the trip to check.');}
  if(current&&current.cover_image_path===update.cover_image_path&&current.cover_mode===update.cover_mode&&current.cover_destination===update.cover_destination)return current;
  if(current&&current.cover_image_path!==update.cover_image_path&&update.cover_image_path)await safeRemove(client,trip,update.cover_image_path);
  throw error??new Error('Trip settings changed in another tab. Refresh and try again.');
}
async function saveCoverFile(client:SupabaseClient,trip:GroupTrip,file:File,mode:'automatic'|'manual',attribution:CoverAttribution|null):Promise<GroupTrip>{
  const blob=await prepareTripPhoto(file);
  // Separate cover namespace by filename, while retaining the existing
  // two-folder private trip storage policy and EXIF-stripping re-encoding.
  const path=`${trip.id}/${trip.owner_id}/cover-${crypto.randomUUID()}.jpg`;
  const {error}=await client.storage.from(TRIP_PHOTOS_BUCKET).upload(path,blob,{contentType:'image/jpeg',upsert:false});
  if(error)throw error;
  const saved=await commitCover(client,trip,{cover_image_path:path,cover_photo_attribution:attribution,cover_mode:mode,cover_destination:mode==='automatic'?trip.destination:null});
  if(saved.cover_image_path===path&&trip.cover_image_path!==path)await safeRemove(client,trip,trip.cover_image_path);
  return saved;
}
/** Called only after trip creation or explicit owner retry; existing manual
 * cover remains untouched when lookup fails. */
export async function findAndSaveTripCover(client:SupabaseClient,trip:GroupTrip,userId:string,preferred?:DestinationCity|null,onProgress?:(value:string)=>void):Promise<GroupTrip|null>{
  await verifyOwner(client,trip,userId);
  onProgress?.('Finding a verified destination photo…');
  const result=await getLicensedDestinationCover(trip.destination,preferred);
  if(!result)return null;
  onProgress?.('Saving the licensed photo privately…');
  return saveCoverFile(client,trip,result.file,'automatic',result.attribution);
}
export async function saveManualTripCover(client:SupabaseClient,trip:GroupTrip,userId:string,file:File):Promise<GroupTrip>{
  await verifyOwner(client,trip,userId);
  return saveCoverFile(client,trip,file,'manual',null);
}
export async function removeTripCover(client:SupabaseClient,trip:GroupTrip,userId:string):Promise<GroupTrip>{
  await verifyOwner(client,trip,userId);
  const saved=await commitCover(client,trip,{cover_image_path:null,cover_photo_attribution:null,cover_mode:'none',cover_destination:null});
  if(saved.cover_image_path===null)await safeRemove(client,trip,trip.cover_image_path);
  return saved;
}
