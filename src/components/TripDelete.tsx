'use client';

import {useEffect,useId,useState,type FormEvent} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {AlertTriangle,Trash2} from 'lucide-react';
import type {GroupTrip} from '@/types/trips';
import {deleteOwnedTrip,exactTripName} from '@/lib/trip-deletion';
import './trip-delete.css';

export default function TripDelete({client,trip,userId,onDeleted}:{client:SupabaseClient;trip:GroupTrip;userId:string;onDeleted:()=>void}){
  const [expanded,setExpanded]=useState(false);
  const [typed,setTyped]=useState('');
  const [working,setWorking]=useState(false);
  const [attempted,setAttempted]=useState(false);
  const [pending,setPending]=useState(false);
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const labelId=useId(),detailsId=useId();
  useEffect(()=>{
    if(trip.owner_id!==userId)return;
    let active=true;
    void client.rpc('roam_trip_deletion_pending',{p_trip_id:trip.id}).then(({data,error})=>{
      if(!active||error)return;
      if(data===true){setPending(true);setAttempted(true);setExpanded(true);}
    });
    return ()=>{active=false;};
  },[client,trip.id,trip.owner_id,userId]);
  if(trip.owner_id!==userId)return null;
  async function confirm(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(working||!exactTripName(trip.title,typed))return;
    setWorking(true);setAttempted(true);setError('');
    try{
      await deleteOwnedTrip(client,trip.id,trip.title,typed,setStatus);
      onDeleted();
    }catch(cause){
      setError(cause instanceof Error?cause.message:'Trip deletion could not be confirmed. Refresh and retry if needed.');
      const state=await client.rpc('roam_trip_deletion_pending',{p_trip_id:trip.id});
      if(state.data===true)setPending(true);
    }
    finally{setWorking(false);setStatus('');}
  }
  return <section className="panel roam-trip-delete" aria-labelledby={labelId}>
    <div className="rtd-header"><span><AlertTriangle size={22}/></span><div><h2 id={labelId}>Delete trip</h2><p>Only the trip owner can permanently delete this trip.</p></div></div>
    {pending&&<p className="rtd-warning" role="alert"><strong>Deletion is pending.</strong> Photos may already be gone. Type the trip name to finish deleting this trip.</p>}
    {!expanded?<button className="rtd-open" type="button" onClick={()=>setExpanded(true)}><Trash2 size={17}/> {pending?'Resume deleting trip…':'Delete trip…'}</button>:<form className="rtd-form" onSubmit={confirm}>
      <div id={detailsId} className="rtd-warning"><strong>This cannot be undone.</strong><p>Deletes <b>{trip.title}</b> for everyone in this trip, including its members, invitations, itinerary, activity votes, stays, personal bookings, flights, chat, expenses, settlements and photos. Other trips and user accounts are not affected. No outside travel reservation or payment will be canceled.</p><p>Photo removal may finish before the rest of the trip is deleted. If interrupted, retry to finish cleanup.</p></div>
      <label htmlFor={labelId+'-confirm'}>Type the exact trip name: <b>{trip.title}</b></label>
      <input id={labelId+'-confirm'} autoComplete="off" spellCheck={false} autoCapitalize="off" aria-describedby={detailsId} disabled={working} value={typed} onChange={e=>setTyped(e.target.value)}/>
      {status&&<p role="status">{status}</p>}
      {error&&<p role="alert">{error}</p>}
      <div className="rtd-actions"><button className="rtd-danger" disabled={working||!exactTripName(trip.title,typed)} type="submit"><Trash2 size={17}/>{working?'Deleting…':attempted?'Retry permanent deletion':'Permanently delete this trip'}</button>
      <button className="rtd-open" type="button" disabled={working} onClick={()=>{setExpanded(false);setTyped('');setError('');}}>{attempted?'Close':'Cancel'}</button></div>
    </form>}
  </section>;
}
