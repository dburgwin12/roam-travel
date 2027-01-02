'use client';
import {useEffect,useRef,useState} from 'react';
import {Bell,BellOff} from 'lucide-react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {safePushDestination} from '@/lib/push-notifications';
import {useRoamInstall} from '@/components/PwaInstallProvider';
import InstallRoam from '@/components/InstallRoam';

function fromBase64Url(value:string){
  const decoded=atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'='));
  return Uint8Array.from(decoded,c=>c.charCodeAt(0));
}
function readyRegistration():Promise<ServiceWorkerRegistration>{
  return new Promise((resolve,reject)=>{
    const timer=window.setTimeout(()=>reject(new Error('Roam is still preparing alerts. Try again in a moment.')),12_000);
    navigator.serviceWorker.ready.then(reg=>{window.clearTimeout(timer);resolve(reg);},error=>{window.clearTimeout(timer);reject(error);});
  });
}
type SubscriptionState={key:string;subscribed:boolean;checked:boolean};
export default function TripPush({client,tripId,userId}:{client:SupabaseClient;tripId:string;userId:string}){
  const install=useRoamInstall();
  const [subscription,setSubscription]=useState<SubscriptionState>({key:'',subscribed:false,checked:false});
  const key=tripId+':'+userId;
  const subscribed=subscription.key===key&&subscription.subscribed;
  const checked=subscription.key===key&&subscription.checked;
  const enabled=subscribed&&install.permission==='granted';
  const [busy,setBusy]=useState(false);
  const activeToggle=useRef(false);
  const [status,setStatus]=useState('');
  const publicKey=process.env.NEXT_PUBLIC_ROAM_VAPID_KEY;

  useEffect(()=>{
    if(!publicKey||install.push!=='available'||install.worker!=='ready')return;
    let current=true;
    void (async()=>{
      try{
        const reg=await readyRegistration();
        const sub=await reg.pushManager.getSubscription();
        if(!current)return;
        if(!sub){setSubscription({key,subscribed:false,checked:true});return;}
        const {data,error}=await client.from('trip_push_subscriptions').select('endpoint').eq('trip_id',tripId).eq('user_id',userId).eq('endpoint',sub.endpoint).maybeSingle();
        if(error)throw error;
        if(current)setSubscription({key,subscribed:Boolean(data),checked:true});
      }catch{
        if(current){setSubscription({key,subscribed:false,checked:true});setStatus('Could not check your alert settings. Please try again.');}
      }
    })();
    return()=>{current=false;};
  },[tripId,userId,client,publicKey,key,install.push,install.worker]);

  async function toggle(){
    if(!publicKey||install.push!=='available'||install.worker!=='ready'||activeToggle.current)return;
    activeToggle.current=true;setBusy(true);setStatus('');
    try{
      // iOS requires the installed Home Screen web app; Android/desktop do
      // not. Ask permission only here, directly in response to the user's tap.
      if(!subscribed){
        const permission=await Notification.requestPermission();
        window.dispatchEvent(new Event('roam-install-change'));
        if(permission==='denied')throw new Error('Notifications are blocked. Allow notifications for Roam in your browser or device settings, then return here.');
        if(permission!=='granted')throw new Error('No permission was granted. You can enable alerts later.');
      }
      const reg=await readyRegistration();
      let sub=await reg.pushManager.getSubscription();
      if(subscribed){
        if(sub){const {error}=await client.from('trip_push_subscriptions').delete().eq('trip_id',tripId).eq('user_id',userId).eq('endpoint',sub.endpoint);if(error)throw error;}
        setSubscription({key,subscribed:false,checked:true});setStatus('Alerts disabled for this trip on this device.');return;
      }
      const created=!sub;
      if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:fromBase64Url(publicKey)});
      const data=sub.toJSON();
      const valid=safePushDestination({endpoint:data.endpoint,p256dh:data.keys?.p256dh,auth_key:data.keys?.auth});
      if(!valid){
        if(created)try{await sub.unsubscribe();}catch{/* best effort */}
        throw new Error('This browser’s notification provider is not supported. Try a current version of Chrome, Firefox or another supported browser.');
      }
      const old=await client.from('trip_push_subscriptions').select('endpoint').eq('trip_id',tripId).eq('user_id',userId).eq('endpoint',valid.endpoint).maybeSingle();
      if(old.error)throw old.error;
      if(!old.data){const {error}=await client.from('trip_push_subscriptions').insert({...valid,trip_id:tripId,user_id:userId});if(error)throw error;}
      setSubscription({key,subscribed:true,checked:true});setStatus('Alerts enabled on this device for organizer announcements.');
    }catch(error){setStatus(error instanceof Error?error.message:'Could not update phone alerts.');}
    finally{activeToggle.current=false;setBusy(false);}
  }
  const ios=install.device.platform==='ios';
  const android=install.device.platform==='android';
  const available=install.push==='available'&&install.worker==='ready';
  const blocked=install.permission==='denied';
  let explanation='Checking support for announcements on this device…';
  if(install.push==='unconfigured')explanation='Device announcements are not configured right now.';
  else if(install.push==='ios-install')explanation='On iPhone and iPad, install Roam to your Home Screen first. Open Roam from its icon, return to this trip’s Chat tab, then tap Enable phone alerts. iOS/iPadOS 16.4 or newer is required.';
  else if(install.push==='unsupported')explanation=ios?'This Home Screen app does not support Web Push. Update to iOS/iPadOS 16.4 or newer and check notification settings.':android?'Web Push is unavailable in this browser. Try a current version of Chrome or Edge on Android. Installation is optional when your browser supports alerts.':'This browser does not support Web Push (or this connection is not secure). Try an updated supported browser.';
  else if(install.worker==='error')explanation='Roam could not prepare notification support in this browser. Refresh and try again.';
  else if(available)explanation=enabled?'Alerts are enabled for this trip on this device.':blocked?'Notifications are blocked. Allow Roam notifications in your browser or device settings before trying again.':android?'Enable alerts for organizer announcements. On Android, you can receive alerts without installing Roam when your browser supports Web Push.':'Choose to get a private notification when an organizer posts an announcement.';
  return <div className="travel-empty trip-push"><div>
      <h3>{enabled?<Bell size={18}/>:<BellOff size={18}/>} Phone announcements</h3>
      <p>{explanation}</p><p className="travel-hint">Notifications never include private chat text or booking details.</p>
      {status&&<p role="status">{status}</p>}
      {(ios||android)&&!install.installed&&<InstallRoam compact/>}
    </div>
    {available&&(subscribed||!blocked)&&<button type="button" className="travel-secondary" disabled={busy||!checked} onClick={()=>void toggle()}>{busy?'Working…':!checked?'Checking…':subscribed?'Turn off alerts':'Enable phone alerts'}</button>}
  </div>;
}
