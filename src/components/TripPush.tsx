'use client';
import {useEffect,useState} from 'react';
import {Bell,BellOff} from 'lucide-react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {safePushDestination} from '@/lib/push-notifications';

function fromBase64Url(value:string){
  const decoded=atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'='));
  return Uint8Array.from(decoded,c=>c.charCodeAt(0));
}
const supported=()=>typeof window!=='undefined'&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;

export default function TripPush({client,tripId,userId}:{client:SupabaseClient;tripId:string;userId:string}){
  const [available,setAvailable]=useState(false);
  const [enabled,setEnabled]=useState(false);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const publicKey=process.env.NEXT_PUBLIC_ROAM_VAPID_KEY;
  useEffect(()=>{
    if(!publicKey||!supported())return;
    let current=true;
    setAvailable(true);
    void navigator.serviceWorker.register('/roam-sw.js').then(async reg=>{
      const sub=await reg.pushManager.getSubscription();
      if(!sub||!current)return;
      const {data,error}=await client.from('trip_push_subscriptions').select('endpoint').eq('trip_id',tripId).eq('user_id',userId).eq('endpoint',sub.endpoint).maybeSingle();
      if(current&&!error)setEnabled(Boolean(data)&&Notification.permission==='granted');
    }).catch(()=>{if(current)setStatus('Phone alerts are unavailable on this device.');});
    return()=>{current=false;};
  },[tripId,userId,client,publicKey]);

  async function toggle(){
    if(!publicKey||!supported())return;
    setBusy(true);setStatus('');
    try{
      // Request only in direct response to the traveler tapping Enable.
      if(!enabled&&await Notification.requestPermission()!=='granted')throw new Error('Notifications are blocked. You can change this in device settings.');
      const reg=await navigator.serviceWorker.ready;
      let sub=await reg.pushManager.getSubscription();
      if(enabled){
        if(sub){const {error}=await client.from('trip_push_subscriptions').delete().eq('trip_id',tripId).eq('user_id',userId).eq('endpoint',sub.endpoint);if(error)throw error;}
        setEnabled(false);setStatus('Phone alerts disabled for this trip.');return;
      }
      if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:fromBase64Url(publicKey)});
      const data=sub.toJSON();
      const valid=safePushDestination({endpoint:data.endpoint,p256dh:data.keys?.p256dh,auth_key:data.keys?.auth});
      if(!valid)throw new Error('This browser’s notification provider is not supported.');
      const old=await client.from('trip_push_subscriptions').select('endpoint').eq('trip_id',tripId).eq('user_id',userId).eq('endpoint',valid.endpoint).maybeSingle();
      if(old.error)throw old.error;
      if(!old.data){const {error}=await client.from('trip_push_subscriptions').insert({...valid,trip_id:tripId,user_id:userId});if(error)throw error;}
      setEnabled(true);setStatus('Phone alerts enabled. You’ll receive organizer announcements.');
    }catch(error){setStatus(error instanceof Error?error.message:'Could not update phone alerts.');}
    finally{setBusy(false);}
  }

  return <div className="travel-empty trip-push"><div><h3>{enabled?<Bell size={18}/>:<BellOff size={18}/>} Phone announcements</h3><p>{enabled?'Enabled on this device.':available?'Choose to get a private notification when an organizer posts an announcement.':'On iPhone, add Roam to your Home Screen to enable alerts. Support depends on your browser.'}</p><p className="travel-hint">Notifications never include private chat text or booking details.</p>{status&&<p role="status">{status}</p>}</div>{available&&<button type="button" className="travel-secondary" disabled={busy} onClick={()=>void toggle()}>{busy?'Working…':enabled?'Turn off alerts':'Enable phone alerts'}</button>}</div>;
}
