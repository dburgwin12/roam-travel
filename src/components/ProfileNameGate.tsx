'use client';
import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {usePathname,useRouter} from 'next/navigation';
import {getSupabaseBrowserClient} from '@/lib/supabase';
import {getOwnProfileName,saveOwnProfileName} from '@/lib/profile-name';
import {requiresProfileName} from '@/lib/profile-name-core';
import {pathWithAuthDestination} from '@/lib/auth-destination';
import ProfileNameCard from '@/components/ProfileNameCard';
import './profile-name.css';

const ProfileNameContext=createContext<string>('');
export function useRoamProfileName(){return useContext(ProfileNameContext);}
type CheckResult={path:string;generation:number;status:'ready'|'name'|'error';userId?:string;name?:string};

export default function ProfileNameGate({children}:{children:ReactNode}){
  const path=usePathname();
  const router=useRouter();
  const [check,setCheck]=useState<CheckResult|null>(null);
  const [generation,setGeneration]=useState(0);
  const gated=requiresProfileName(path);
  const result=check?.path===path&&check.generation===generation?check:null;

  useEffect(()=>{
    if(!gated||!path)return;
    let active=true;
    async function inspect(){
      const client=getSupabaseBrowserClient();
      const base={path:path!,generation};
      if(!client){if(active)setCheck({...base,status:'ready'});return;}
      try{
        const {data,error}=await client.auth.getUser();
        if(!active)return;
        if(error||!data.user||!data.user.email_confirmed_at){
          // Parent routes retain their existing anonymous/verification flows.
          setCheck({...base,status:'ready'});return;
        }
        const name=await getOwnProfileName(client,data.user.id);
        if(active)setCheck({...base,status:name?'ready':'name',userId:data.user.id,name:name??''});
      }catch{
        if(active)setCheck({...base,status:'error'});
      }
    }
    void inspect();
    return()=>{active=false;};
  },[gated,path,generation]);

  if(!gated)return <ProfileNameContext.Provider value="">{children}</ProfileNameContext.Provider>;
  if(!result)return <main className="roam-name-loading" role="status">Getting your travel space ready…</main>;
  if(result.status==='error')return <main className="roam-name-loading"><p role="alert">We could not check your travel profile. Please try again.</p><button type="button" className="roam-name-primary" onClick={()=>setGeneration(n=>n+1)}>Try again</button></main>;
  if(result.status==='name'&&result.userId){
    const userId=result.userId;
    return <ProfileNameCard onSave={async raw=>{
      const client=getSupabaseBrowserClient();
      if(!client)throw new Error('Travel profiles are unavailable right now.');
      const saved=await saveOwnProfileName(client,userId,raw);
      // The underlying invite or private route has not moved or mounted.
      setCheck({path:path!,generation,status:'ready',userId,name:saved});
    }} onLeave={async()=>{
      const client=getSupabaseBrowserClient();
      if(!client)throw new Error('Could not sign out.');
      const {error}=await client.auth.signOut({scope:'local'});
      if(error)throw error;
      router.replace(pathWithAuthDestination('/login',path));router.refresh();
    }}/>;
  }
  return <ProfileNameContext.Provider value={result.name??''}>{children}</ProfileNameContext.Provider>;
}
