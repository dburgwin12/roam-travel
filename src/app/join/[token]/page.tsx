'use client';
import {FormEvent,useCallback,useEffect,useState} from 'react';
import Link from 'next/link';
import {useParams} from 'next/navigation';
import {getSupabaseBrowserClient} from '@/lib/supabase';
import {getShareInviteStatus,isShareInviteToken,normalizeShareName,requestShareInvite,shareInvitePath,type GuestShareStatus} from '@/lib/share-invites';
import '../../dashboard/dashboard.css';

type PageState=GuestShareStatus|{status:'checking'|'login'|'error';approved_trip_id:null};
export default function JoinTripPage(){
  const {token}=useParams<{token:string}>();
  const [state,setState]=useState<PageState>({status:'checking',approved_trip_id:null});
  const [name,setName]=useState('');
  const [accountEmail,setAccountEmail]=useState<string|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const valid=isShareInviteToken(token);
  const loginHref=valid?'/login?next='+encodeURIComponent(shareInvitePath(token)):'/login';
  const refresh=useCallback(async()=>{
    if(!valid){setState({status:'unavailable',approved_trip_id:null});return;}
    const client=getSupabaseBrowserClient();
    if(!client){setState({status:'error',approved_trip_id:null});return;}
    try{
      const {data,error}=await client.auth.getUser();
      if(error||!data.user){setAccountEmail(null);setState({status:'login',approved_trip_id:null});return;}
      setAccountEmail(data.user.email??null);
      const status=await getShareInviteStatus(client,token);
      setState(status);
      if(status.status==='available'){
        const {data:profile}=await client.from('profiles').select('display_name').eq('id',data.user.id).maybeSingle();
        if(typeof profile?.display_name==='string')setName(current=>current||profile.display_name.slice(0,80));
      }
    }catch{setState({status:'error',approved_trip_id:null});}
  },[token,valid]);
  useEffect(()=>{void refresh();},[refresh]);
  // Pending travelers can refresh without re-claiming the link. No trip data
  // is fetched until the database confirms their current membership.
  useEffect(()=>{
    if(state.status!=='pending')return;
    const interval=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh();},15000);
    return ()=>window.clearInterval(interval);
  },[state.status,refresh]);
  async function request(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const client=getSupabaseBrowserClient();
    if(!client||!valid||busy||state.status!=='available')return;
    if(!normalizeShareName(name)){setMessage('Enter a display name of 1–80 characters.');return;}
    setBusy(true);setMessage('');
    try{setState(await requestShareInvite(client,token,name));}
    catch(error){setMessage(error instanceof Error?error.message:'Could not request access.');}
    finally{setBusy(false);}
  }
  return <main className="authpage"><section className="authcard">
    <Link href="/" className="brand">✳ roam.</Link>
    <h1>Join a Roam trip</h1>
    {state.status==='checking'?<p role="status">Checking the one-time invitation…</p>:
      state.status==='login'?<>
        <p>Sign in or create a Roam account with a verified email to request access. Your organizer must approve you first.</p>
        <Link href={loginHref} className="primary authlink" prefetch={false}>Sign in or create account</Link>
      </>:state.status==='verification_required'?<>
        <p role="status">Your account needs a verified email address. Confirm your email, sign in again, and return to this link.</p>
        <Link href={loginHref} className="primary authlink" prefetch={false}>Sign in</Link>
        <button type="button" className="textbutton" onClick={()=>void refresh()}>Check again</button>
      </>:state.status==='available'?<>
        <p>Request access and wait for your organizer to approve you. Your display name and verified email will be shown only to the trip owner.</p>
        {accountEmail&&<p className="account-email">Signed in as <strong><bdi>{accountEmail}</bdi></strong>. <Link href={loginHref} prefetch={false}>Use a different email</Link></p>}
        <form onSubmit={request}>
          <label htmlFor="joinName">Your name for the organizer</label>
          <input id="joinName" value={name} onChange={event=>setName(event.target.value)} maxLength={80} required autoComplete="name" placeholder="Your display name"/>
          <button className="primary" disabled={busy} type="submit">{busy?'Requesting…':'Request access'}</button>
        </form>
      </>:state.status==='pending'?<>
        <p role="status">Your request is waiting for the trip owner’s approval. This link is reserved for your verified account. Come back here to check the result.</p>
        <button type="button" className="primary" onClick={()=>void refresh()}>Check approval status</button>
      </>:state.status==='approved'||state.status==='already_member'?<>
        <p role="status">{state.status==='approved'?'You’re approved! Welcome to the crew.':'You already have access to this trip.'}</p>
        {state.approved_trip_id&&<Link href={'/trips/'+state.approved_trip_id} className="primary authlink" prefetch={false}>Open your trip</Link>}
      </>:state.status==='denied'?<p role="status">Your request was not approved. Ask the organizer for a new invitation if this was a mistake.</p>:
      state.status==='unavailable'?<p role="status">This one-time link is unavailable. It may have expired, been revoked, or already been claimed. Ask the organizer for a new link.</p>:
      <><p role="status">Could not check your invite right now.</p><button type="button" className="primary" onClick={()=>void refresh()}>Try again</button></>}
    {message&&<p role="status">{message}</p>}
    <p><Link className="textbutton authlink" href="/dashboard">Go to my trips</Link></p>
  </section></main>;
}
