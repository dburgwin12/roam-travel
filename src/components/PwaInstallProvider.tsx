'use client';
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {consumeNativeInstall,deviceInfo,isInstalledDisplay,pushCapability,type DeviceInfo,type InstallCapture,type InstallOutcome,type PushCapability} from '@/lib/pwa-install';

declare global{interface Window{__roamInstallCapture?:InstallCapture;}interface Navigator{standalone?:boolean;}}
type InstallState={ready:boolean;device:DeviceInfo;standalone:boolean;installed:boolean;nativePrompt:boolean;push:PushCapability;permission:NotificationPermission|'unavailable';worker:'checking'|'ready'|'error'|'unsupported'};
const initial:InstallState={ready:false,device:{platform:'other',browser:'other'},standalone:false,installed:false,nativePrompt:false,push:'checking',permission:'unavailable',worker:'checking'};
type Context=InstallState & {requestInstall:()=>Promise<InstallOutcome>;busy:boolean};
const PwaContext=createContext<Context>({...initial,busy:false,requestInstall:async()=> 'manual'});
export function useRoamInstall(){return useContext(PwaContext);}

// The beforeInteractive script captures an early native event across app
// hydration and route transitions. Fallback listeners cover a failed script.
export default function PwaInstallProvider({children}:{children:ReactNode}){
  const [state,setState]=useState<InstallState>(initial);
  const [busy,setBusy]=useState(false);
  const activeRequest=useRef(false);
  const workerState=useRef<InstallState['worker']>('checking');

  const refresh=useCallback(()=>{
    if(typeof window==='undefined')return;
    const device=deviceInfo({userAgent:navigator.userAgent,platform:navigator.platform,maxTouchPoints:navigator.maxTouchPoints});
    const standalone=isInstalledDisplay(navigator.standalone,
      (device.platform==='ios'?['standalone']:['standalone','fullscreen','minimal-ui','window-control-overlay']).some(mode=>window.matchMedia('(display-mode: '+mode+')').matches));
    const hasNotification='Notification' in window;
    const capability=pushCapability(Boolean(process.env.NEXT_PUBLIC_ROAM_VAPID_KEY),device,standalone,window.isSecureContext,'serviceWorker' in navigator,'PushManager' in window,hasNotification);
    setState({ready:true,device,standalone,installed:standalone||Boolean(window.__roamInstallCapture?.installed),nativePrompt:Boolean(window.__roamInstallCapture?.prompt),push:capability,permission:hasNotification?Notification.permission:'unavailable',worker:workerState.current});
  },[]);
  useEffect(()=>{
    let live=true;
    const handle=()=>{if(live)refresh();};
    const fallbackPrompt=(event:Event)=>{
      event.preventDefault();
      const capture=window.__roamInstallCapture??={prompt:null,installed:false};
      if(!capture.installed&&'prompt' in event&&'userChoice' in event)capture.prompt=event as InstallCapture['prompt'];
      handle();
    };
    const fallbackInstalled=()=>{
      const capture=window.__roamInstallCapture??={prompt:null,installed:false};
      capture.installed=true;capture.prompt=null;handle();
    };
    const media=['standalone','fullscreen','minimal-ui','window-control-overlay'].map(mode=>window.matchMedia('(display-mode: '+mode+')'));
    window.addEventListener('roam-install-change',handle);
    window.addEventListener('beforeinstallprompt',fallbackPrompt);
    window.addEventListener('appinstalled',fallbackInstalled);
    window.addEventListener('focus',handle);
    document.addEventListener('visibilitychange',handle);
    media.forEach(query=>{if(query.addEventListener)query.addEventListener('change',handle);else query.addListener?.(handle);});
    if(window.isSecureContext&&'serviceWorker' in navigator){
      // Registration makes the existing generic-notification-only worker
      // available; it never grants notification permission or caches trip data.
      void navigator.serviceWorker.register('/roam-sw.js').then(()=>{
        workerState.current='ready';handle();
      }).catch(()=>{workerState.current='error';handle();});
    }else workerState.current='unsupported';
    handle();
    return()=>{live=false;window.removeEventListener('roam-install-change',handle);window.removeEventListener('beforeinstallprompt',fallbackPrompt);window.removeEventListener('appinstalled',fallbackInstalled);window.removeEventListener('focus',handle);document.removeEventListener('visibilitychange',handle);media.forEach(query=>{if(query.removeEventListener)query.removeEventListener('change',handle);else query.removeListener?.(handle);});};
  },[refresh]);
  async function requestInstall(){
    if(activeRequest.current)return 'manual' as const;
    activeRequest.current=true;setBusy(true);
    try{return await consumeNativeInstall(window.__roamInstallCapture);}
    finally{activeRequest.current=false;setBusy(false);refresh();}
  }
  return <PwaContext.Provider value={{...state,busy,requestInstall}}>{children}</PwaContext.Provider>;
}
