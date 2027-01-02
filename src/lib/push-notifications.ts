export type PushDestination={endpoint:string;p256dh:string;auth_key:string};
export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function safePushDestination(value:unknown):PushDestination|null {
  if(!value||typeof value!=='object')return null;
  const v=value as PushDestination;
  if(typeof v.endpoint!=='string'||v.endpoint.length>2048||/[\x00-\x20\x7f\\]/.test(v.endpoint)||typeof v.p256dh!=='string'||typeof v.auth_key!=='string'||
    !/^[A-Za-z0-9_-]{87}$/.test(v.p256dh)||!/^B[A-Za-z0-9_-]{86}$/.test(v.p256dh)||!/^[A-Za-z0-9_-]{22}$/.test(v.auth_key))return null;
  try {
    const u=new URL(v.endpoint);
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||u.search)return null;
    // Only the documented mainstream push service hosts. Never pass an
    // arbitrary user endpoint to the dispatcher (including redirects).
    const valid=(u.hostname==='fcm.googleapis.com'&&u.pathname.startsWith('/fcm/send/'))
      ||(u.hostname==='updates.push.services.mozilla.com'&&u.pathname.startsWith('/wpush/'))
      ||(u.hostname==='web.push.apple.com'&&u.pathname.length>20);
    if(!valid||u.pathname.length<24)return null;
    return {endpoint:u.href,p256dh:v.p256dh,auth_key:v.auth_key};
  } catch{return null;}
}
export function genericAnnouncementPayload(tripId:string){
  if(!UUID.test(tripId))throw Error('Invalid trip ID');
  return {title:'Roam',body:'A new trip announcement is ready to read.',path:'/trips/'+tripId+'?tab=chat'};
}
export async function dispatchAnnouncementPush(tripId:string,messageId:string){
  const response=await fetch('/api/push/announcement',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tripId,messageId})});
  if(!response.ok)throw new Error('Announcement posted, but phone delivery could not be confirmed.');
  const delivery=await response.json();
  if(delivery?.failed>0)throw new Error('Announcement posted, but some phone deliveries could not be confirmed.');
}

export async function clearDevicePushOnSignOut(client:import('@supabase/supabase-js').SupabaseClient,userId:string){
  if(typeof navigator==='undefined'||!('serviceWorker' in navigator))return;
  try{
    const reg=await navigator.serviceWorker.getRegistration('/');const sub=await reg?.pushManager.getSubscription();
    if(!sub)return;
    await client.from('trip_push_subscriptions').delete().eq('user_id',userId).eq('endpoint',sub.endpoint);
    await sub.unsubscribe();
  }catch{/* sign-out must remain available even offline */}
}
