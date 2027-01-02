'use client';
import { useCallback,useEffect,useMemo,useState } from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {createShareInvite,listShareInvites,decideShareInvite,revokeShareInvite,shareInviteUrl,normalizeSharePhone,shareInviteSmsHref,type ShareInvite,type NewShareInvite} from '@/lib/share-invites';
import {Check,CircleX,Copy,QrCode,RefreshCw,Smartphone} from 'lucide-react';
import './trip-share-invites.css';

type Props={client:SupabaseClient;tripId:string;onApproved?:()=>void|Promise<void>};
type FreshLink={invite:NewShareInvite;url:string;qr:string|null};
const statusLabel:Record<ShareInvite['status'],string>={open:'Ready to share',pending:'Awaiting approval',approved:'Approved',denied:'Denied',revoked:'Revoked',expired:'Expired'};
const displayDate=(date:string)=>new Date(date).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});

export default function TripShareInvites({client,tripId,onApproved}:Props){
  const [invites,setInvites]=useState<ShareInvite[]>([]);
  const [fresh,setFresh]=useState<FreshLink|null>(null);
  const [phone,setPhone]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [loading,setLoading]=useState(true);

  const refresh=useCallback(async()=>{
    try{const items=await listShareInvites(client,tripId);setInvites(items);}
    catch(error){setMessage(error instanceof Error?error.message:'Could not load share invites.');}
    finally{setLoading(false);}
  },[client,tripId]);
  useEffect(()=>{
    let active=true;
    void listShareInvites(client,tripId).then(items=>{if(active)setInvites(items);}).catch(()=>{if(active)setMessage('Could not load share invites. Refresh to try again.');}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[client,tripId]);
  useEffect(()=>{
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible'&&!busy)void refresh();},30000);
    return ()=>window.clearInterval(timer);
  },[refresh,busy]);
  const pending=invites.filter(invite=>invite.status==='pending').length;
  const freshStatus=fresh?invites.find(item=>item.id===fresh.invite.id)?.status:undefined;
  const shareable=fresh&&(freshStatus===undefined||freshStatus==='open')&&Date.parse(fresh.invite.expires_at)>Date.now();
  const sms=useMemo(()=>fresh?shareInviteSmsHref(phone,fresh.url):null,[phone,fresh]);
  const validPhone=normalizeSharePhone(phone)!==null;

  async function create(){
    setBusy(true);setMessage('');setPhone('');
    try{
      const invite=await createShareInvite(client,tripId);
      const url=shareInviteUrl(window.location.origin,invite.token);
      setFresh({invite,url,qr:null});
      try{
        // This is a local browser-side QR render, not a third-party endpoint.
        const QR=await import('qrcode');
        const qr=await QR.toDataURL(url,{width:224,margin:4,errorCorrectionLevel:'M'});
        setFresh({invite,url,qr});
        setMessage('One-time link ready. Copy it, show its QR code, or open your phone’s text composer.');
      }catch{setMessage('Your link is ready, but the QR image could not be created. You can still copy or text the link.');}
      await refresh();
    }catch(error){setMessage(error instanceof Error?error.message:'Could not create link.');}
    finally{setBusy(false);}
  }
  async function copyLink(){
    if(!fresh||!shareable)return;
    try{await navigator.clipboard.writeText(fresh.url);setMessage('Join link copied.');}
    catch{setMessage('Clipboard unavailable. Select and copy the link in the field.');}
  }
  async function decide(invite:ShareInvite,approve:boolean){
    setBusy(true);setMessage('');
    try{
      await decideShareInvite(client,tripId,invite.id,approve);
      setMessage(approve?'Request approved. This traveler now has access.':'Request denied. The link can no longer be used.');
      await refresh();
      if(approve&&onApproved)try{await onApproved();}catch{/* Membership approval has already succeeded. */}
    }catch(error){setMessage(error instanceof Error?error.message:'Could not decide this request.');}
    finally{setBusy(false);}
  }
  async function revoke(invite:ShareInvite){
    setBusy(true);setMessage('');
    try{
      const result=await revokeShareInvite(client,tripId,invite.id);
      if(fresh?.invite.id===invite.id){setFresh(null);setPhone('');}
      setMessage(result==='revoked'?'Share link revoked.':'This invitation has already been decided.');
      await refresh();
    }catch(error){setMessage(error instanceof Error?error.message:'Could not revoke link.');}
    finally{setBusy(false);}
  }

  return <section className="panel share-invite-panel" aria-label="One-time share invites">
    <span className="roam-eyebrow">EASY ONBOARDING</span>
    <h2><QrCode size={21} aria-hidden/> Invite with QR or text</h2>
    <p>One person can request access through each link. Links expire after 7 days, and you approve every request before they see your trip.</p>
    <button className="primary" type="button" disabled={busy} onClick={()=>void create()}>{busy?'Please wait…':'Create one-time join link'}</button>
    {fresh&&shareable&&<div className="share-invite-ready">
      <div className="share-invite-qr">
        {/* Data URL generated locally by the QR encoder. No external image server. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {fresh.qr?<img src={fresh.qr} alt="Scan this one-time Roam join QR code" width={224} height={224}/>:<p>Preparing QR code…</p>}
        <div><strong>Scan to request access</strong><small>Expires {displayDate(fresh.invite.expires_at)}.</small></div>
      </div>
      <label htmlFor="shareInviteUrl">One-time join link</label>
      <div className="share-invite-copy">
        <input id="shareInviteUrl" type="text" value={fresh.url} readOnly onFocus={event=>event.target.select()}/>
        <button type="button" className="travel-secondary" onClick={()=>void copyLink()}><Copy size={15} aria-hidden/> Copy link</button>
      </div>
      <p className="share-invite-help">Copy or share this now. For security, the original link cannot be recovered later; you can make a new one instead.</p>
      <label htmlFor="shareInvitePhone">Phone number (optional)</label>
      <input id="shareInvitePhone" type="tel" autoComplete="off" value={phone} placeholder="+1 555 010 1234" maxLength={40} onChange={event=>setPhone(event.target.value)}/>
      {!validPhone&&<p className="share-invite-help" role="alert">Include a country code, such as +1 for the US.</p>}
      {sms&&validPhone?<a className="share-invite-sms travel-secondary" href={sms}><Smartphone size={16} aria-hidden/> Open text composer</a>:<button className="travel-secondary" disabled type="button">Open text composer</button>}
      <small className="share-invite-help">Your device opens a message draft. You select the recipient and send it yourself. Roam does not store this number or send a text.</small>
    </div>}
    {message&&<p className="notice" role="status">{message}</p>}
    <div className="share-invite-list-heading">
      <h3>Access requests {pending>0?<span className="share-invite-count">{pending}</span>:null}</h3>
      <button className="travel-secondary" type="button" disabled={busy||loading} onClick={()=>void refresh()}><RefreshCw size={15} aria-hidden/> Refresh</button>
    </div>
    {loading?<p role="status">Loading requests…</p>:invites.length===0?<p>No share links yet.</p>:invites.map(invite=><article key={invite.id} className="share-invite-entry">
      <div className="share-invite-row"><span className={'share-invite-status '+invite.status}>{statusLabel[invite.status]}</span><small>Created {displayDate(invite.created_at)}</small></div>
      {invite.requester_name&&invite.requester_email?<div className="share-invite-identity"><strong><bdi>{invite.requester_name}</bdi></strong><small>Verified email at request: <bdi>{invite.requester_email}</bdi></small></div>:<p>No traveler has requested access.</p>}
      {(invite.status==='open'||invite.status==='pending')&&<small>Expires {displayDate(invite.expires_at)}</small>}
      {invite.status==='pending'&&<div className="share-invite-actions">
        <button type="button" className="primary" disabled={busy} onClick={()=>void decide(invite,true)}><Check size={15} aria-hidden/> Approve access</button>
        <button type="button" className="travel-secondary" disabled={busy} onClick={()=>void decide(invite,false)}><CircleX size={15} aria-hidden/> Deny request</button>
      </div>}
      {(invite.status==='open'||invite.status==='pending')&&<button type="button" className="textbutton" disabled={busy} onClick={()=>void revoke(invite)}>Revoke link</button>}
      {invite.status==='approved'&&<small>Manage their trip access in the Travel crew panel.</small>}
    </article>)}
  </section>;
}
