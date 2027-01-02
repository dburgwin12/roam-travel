'use client';
import { useState } from 'react';
import { CalendarDays,Clock,MapPin,RefreshCw,Users } from 'lucide-react';
import type { ActivitySuggestion,VoteChoice } from '@/types/trips';
import { activityAttendees,activityTimeLabel,attendeeName,groupActivities,type ActivityAttendee } from '@/lib/activity-schedule';
import './trip-activity-board.css';

interface Props {
  activities:ActivitySuggestion[];roster:ActivityAttendee[];userId:string;busy?:boolean;
  rosterError?:boolean;
  onVote:(itemId:string,choice:VoteChoice)=>void;
  onSaveName?:(name:string)=>Promise<void>;
  onRefresh?:()=>void;
}
function dateLabel(date:string|null){
  return date?new Date(date+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric',timeZone:'UTC'}):'Date to be decided';
}
export function ActivityAttendeeNames({item,roster,userId}: {item:ActivitySuggestion;roster:ActivityAttendee[];userId:string}){
  const yes=activityAttendees(item,roster,'yes'),maybe=activityAttendees(item,roster,'maybe');
  return <div className="roam-attendee-names">
    <p><b>{item.status==='approved'?'Going':'Interested (tentative)'}</b> {yes.length?yes.map(person=>attendeeName(person,userId)).join(', '):'No named RSVPs yet'}</p>
    {maybe.length>0&&<p><b>Maybe</b> {maybe.map(person=>attendeeName(person,userId)).join(', ')}</p>}
  </div>;
}
export default function TripActivityBoard({activities,roster,userId,busy,rosterError,onVote,onSaveName,onRefresh}:Props){
  const [traveler,setTraveler]=useState('');
  const [editingName,setEditingName]=useState(false);
  const [nameDraft,setNameDraft]=useState('');
  const [nameSaving,setNameSaving]=useState(false);
  const [nameError,setNameError]=useState('');
  const ownName=roster.find(p=>p.user_id===userId)?.display_name??'';
  const filter=roster.some(p=>p.user_id===traveler)?traveler:'';
  const groups=groupActivities(activities,filter);
  return <section className="roam-itinerary-board" aria-label="Group itinerary">
    <header><div><span className="roam-eyebrow">THE CREW&apos;S PLANS</span><h3><CalendarDays size={24}/> Itinerary board</h3><p>See who plans to go where and when. Different groups can do different things at the same time. This is based on RSVPs, not live location.</p></div>
      <div className="roam-itinerary-controls"><label>Show plans for<select aria-label="Filter itinerary by traveler" value={filter} onChange={event=>setTraveler(event.target.value)}><option value="">Everyone</option>{roster.map(p=><option value={p.user_id} key={p.user_id}>{attendeeName(p,userId)}</option>)}</select></label>{onRefresh&&<button type="button" className="travel-secondary" disabled={busy} onClick={onRefresh}><RefreshCw size={15}/> Refresh itinerary</button>}</div></header>
    {onSaveName&&!rosterError&&<div className="roam-itinerary-name">{editingName?<form onSubmit={async event=>{event.preventDefault();setNameSaving(true);setNameError('');try{await onSaveName(nameDraft);setEditingName(false);}catch(error){setNameError(error instanceof Error?error.message:'Could not save your name.');}finally{setNameSaving(false);}}}><label>Your display name<input maxLength={60} required value={nameDraft} onChange={event=>setNameDraft(event.target.value)} placeholder="Your first name"/></label><button type="submit" className="travel-secondary" disabled={nameSaving||busy||!nameDraft.trim()}>Save name</button><button type="button" className="travel-secondary" disabled={nameSaving} onClick={()=>setEditingName(false)}>Cancel</button>{nameError&&<p role="alert">{nameError}</p>}</form>:<button type="button" className="travel-secondary" onClick={()=>{setNameDraft(ownName.includes('@')?'':ownName);setEditingName(true);setNameError('');}}>{ownName&&!ownName.includes('@')?'Edit my display name':'Add my display name'}</button>}<small>Your trip crew sees the display name, not your account email.</small></div>}
    {rosterError&&<p role="status">Traveler names could not load. Refresh the trip to try again.</p>}
    {!groups.length&&<p className="roam-itinerary-empty">{filter?'No going or maybe RSVPs for this traveler yet.':'No suggested or approved activities yet.'}</p>}
    {groups.map(group=><section className="roam-itinerary-day" key={group.date??'unscheduled'}><h4>{dateLabel(group.date)}</h4><div className="roam-itinerary-grid">{group.activities.map(item=>{
      const time=activityTimeLabel(item.scheduled_start_time);
      const end=activityTimeLabel(item.scheduled_end_time);
      const ownChoice=item.experience_votes?.find(v=>v.user_id===userId)?.choice;
      return <article className="roam-itinerary-event" key={item.id}>
        <div className="roam-itinerary-event-top"><span><Clock size={15}/> {time?(time+(end?' – '+end:'')+' local'):'Time TBD'}</span><span className={'travel-pill '+item.status}>{item.status==='approved'?'Approved':'Tentative'}</span></div>
        <h5>{item.title}</h5>
        {(item.city||item.location)&&<p className="roam-itinerary-place"><MapPin size={14}/><span>{[item.city,item.location].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(' · ')}</span></p>}
        <ActivityAttendeeNames item={item} roster={roster} userId={userId}/>
        <div className="roam-itinerary-votes" aria-label={'Your RSVP for '+item.title}>{(['yes','maybe','no'] as VoteChoice[]).map(choice=><button key={choice} type="button" disabled={busy} aria-pressed={ownChoice===choice} onClick={()=>onVote(item.id,choice)}>{choice==='yes'?item.status==='approved'?'Going':'Interested':choice==='maybe'?'Maybe':'Pass'}</button>)}</div>
      </article>;
    })}</div></section>)}
    <p className="roam-itinerary-foot"><Users size={16}/> Only current trip members are shown; no RSVP is not an RSVP to go.</p>
  </section>;
}
