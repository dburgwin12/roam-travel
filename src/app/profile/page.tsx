'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import ProfileNameCard from '@/components/ProfileNameCard';
import {getSupabaseBrowserClient} from '@/lib/supabase';
import {getOwnProfileName,saveOwnProfileName} from '@/lib/profile-name';

type State={status:'loading'|'error'|'login'}|{status:'ready';userId:string;name:string};
export default function ProfilePage(){
  const router=useRouter();
  const [state,setState]=useState<State>({status:'loading'});
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true;
    async function load(){
      try{
        const client=getSupabaseBrowserClient();
        if(!client)throw new Error('Profile unavailable');
        const {data,error}=await client.auth.getUser();
        if(!active)return;
        if(error||!data.user||!data.user.email_confirmed_at){setState({status:'login'});return;}
        const name=await getOwnProfileName(client,data.user.id);
        if(active)setState({status:'ready',userId:data.user.id,name:name??''});
      }catch{if(active)setState({status:'error'});}
    }
    void load();return()=>{active=false;};
  },[retry]);
  if(state.status==='loading')return <main className="roam-name-loading" role="status">Loading your profile…</main>;
  if(state.status==='login')return <main className="roam-name-loading"><p>Sign in with a verified email to edit your travel profile.</p><Link href="/login" className="roam-name-primary">Sign in</Link></main>;
  if(state.status==='error')return <main className="roam-name-loading"><p role="alert">We could not load your profile.</p><button className="roam-name-primary" type="button" onClick={()=>{setState({status:'loading'});setRetry(n=>n+1);}}>Try again</button></main>;
  if(state.status!=='ready')return null;
  return <ProfileNameCard editing initialName={state.name} onLeave={()=>router.push('/dashboard')} onSave={async raw=>{
    const client=getSupabaseBrowserClient();
    if(!client)throw new Error('Travel profiles are unavailable right now.');
    await saveOwnProfileName(client,state.userId,raw);
    router.push('/dashboard');router.refresh();
  }}/>;
}
