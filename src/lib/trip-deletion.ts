import type { SupabaseClient } from '@supabase/supabase-js';
// Same private bucket as trip-photos; intentionally one fixed cleanup target.
const TRIP_PHOTOS_BUCKET='roam-trip-photos';
export function exactTripName(expected:string,typed:string){return Boolean(expected)&&expected===typed;}
export function validatedTripPhotoPaths(tripId:string,raw:unknown):string[] {
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(tripId)||!Array.isArray(raw)||raw.length>100)throw new Error('Invalid photo cleanup response.');
  for(const path of raw){
    if(typeof path!=='string'||!path.startsWith(tripId+'/')||path.length>1024||/[\\\x00-\x1f\x7f]/.test(path)||path.split('/').some(part=>!part||part==='.'||part==='..'))throw new Error('Invalid photo cleanup response.');
  }
  return [...new Set(raw as string[])];
}
export async function deleteOwnedTrip(client:SupabaseClient,tripId:string,expectedTitle:string,typedTitle:string,onProgress?:(progress:string)=>void):Promise<void>{
  if(!exactTripName(expectedTitle,typedTitle))throw new Error('Enter the exact trip name.');
  // Every iteration rechecks current ownership and confirmed title on-server.
  // Never enumerate the bucket broadly, and never delete SQL storage metadata.
  let previous='';
  for(let batch=0;batch<1000;batch++){
    onProgress?.('Checking remaining trip photos…');
    const {data,error}=await client.rpc('roam_begin_trip_deletion',{p_trip_id:tripId,p_title:typedTitle});
    if(error)throw new Error('Could not continue deleting this trip. Check your access and the current trip name, then retry.');
    const paths=validatedTripPhotoPaths(tripId,data);
    if(!paths.length){
      onProgress?.('Deleting the trip and its saved records…');
      const done=await client.rpc('roam_finish_trip_deletion',{p_trip_id:tripId,p_title:typedTitle});
      if(done.error||done.data!==tripId)throw new Error('Trip deletion was not confirmed. Refresh to check whether it still exists, then retry if necessary.');
      return;
    }
    const signature=JSON.stringify(paths);
    if(signature===previous)throw new Error('Trip photo cleanup did not finish. Some photos may already be gone. Try deleting this same trip again.');
    previous=signature;
    onProgress?.('Removing saved trip photos…');
    const removed=await client.storage.from(TRIP_PHOTOS_BUCKET).remove(paths);
    if(removed.error)throw new Error('Trip photo cleanup was interrupted. Some photos may already be gone. Try deleting this same trip again.');
  }
  throw new Error('Cleanup has more photos to remove. Try deleting this same trip again.');
}
