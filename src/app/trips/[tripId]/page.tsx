'use client';
import { useEffect, useState } from 'react';
import { useRoamScrollReveal } from '@/lib/use-roam-scroll-reveal';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, BedDouble, CalendarDays, Compass, House, MapPin, Plus, Users, Plane, Clock, CircleCheck, Pencil, ExternalLink, MessageCircle, WalletCards, UtensilsCrossed } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import TripInvitations from '@/components/TripInvitations';
import TripShareInvites from '@/components/TripShareInvites';
import TripMembers from '@/components/TripMembers';
import PersonalBookings from '@/components/PersonalBookings';
import TripFlightBoard from '@/components/TripFlightBoard';
import TripSettings from '@/components/TripSettings';
import TripDelete from '@/components/TripDelete';
import { exactDestinationArea } from '@/lib/destination-areas';
import {TripCityRoute} from '@/components/CityStops';
import {chronologicalStays} from '@/lib/trip-city-stops';
import TripWeather from '@/components/TripWeather';
import TravelDetailsForm from '@/components/TravelDetailsForm';
import TripPhoto from '@/components/TripPhoto';
import TravelCardDetails from '@/components/TravelCardDetails';
import TravelCardCarousel from '@/components/TravelCardCarousel';
import {useTripCover,tripCoverBackground,TripCoverCredit} from '@/components/TripCover';
import TripChat, { TripAnnouncementSummary, useTripChatUnread } from '@/components/TripChat';
import TripMoney from '@/components/TripMoney';
import TripActivityBoard,{ActivityAttendeeNames} from '@/components/TripActivityBoard';
import {activityTimeLabel,type ActivityAttendee} from '@/lib/activity-schedule';
import TripPush from '@/components/TripPush';
import { saveOwnChatName } from '@/lib/trip-chat';
import { dispatchAnnouncementPush } from '@/lib/push-notifications';
import { getActivityRoster, getTripSuggestions, reviewActivity, suggestActivity, updateActivity, voteOnActivity } from '@/lib/trips';
import { getTripAccommodations, reviewAccommodation, suggestAccommodation, updateAccommodation } from '@/lib/accommodations';
import { classifyTravelUrl, safeRestaurantMenuUrl, safeAccommodationListingUrl } from '@/lib/travel-import';
import type { ActivitySuggestion, GroupTrip, TripRole, VoteChoice } from '@/types/trips';
import type { TripAccommodation } from '@/types/accommodations';
import './trip.css';

type Tab='home'|'stay'|'plans'|'money'|'chat'|'crew';
type Editor={kind:'stay';existing?:TripAccommodation}|{kind:'activity';existing?:ActivitySuggestion};
const tabs = [{id:'home',label:'Home',icon:House},{id:'stay',label:'Stay',icon:BedDouble},{id:'plans',label:'Plans',icon:Compass},{id:'money',label:'Money',icon:WalletCards},{id:'chat',label:'Chat',icon:MessageCircle},{id:'crew',label:'Crew',icon:Users}] as const;
function dateLabel(date:string|null) {
  return date?new Date(date+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'Not set';
}
function timeLabel(time:string|null|undefined){if(!time)return '';const [h,m]=time.split(':').map(Number);return Number.isFinite(h)&&Number.isFinite(m)?((h%12||12)+':'+String(m).padStart(2,'0')+' '+(h>=12?'PM':'AM')):'';}
function priceLabel(amount:number|null|undefined,currency:string) {
  if(amount===null||amount===undefined)return 'Price TBD';
  try{return new Intl.NumberFormat('en-US',{style:'currency',currency,maximumFractionDigits:2}).format(amount);}catch{return currency+' '+amount;}
}
function publicLink(raw:string|null|undefined) {
  if(!raw)return undefined;
  const link=classifyTravelUrl(raw);
  return link.kind==='airbnb-listing'||link.kind==='public'?link.url:undefined;
}

export default function TripPage() {
  const params=useParams<{tripId:string}>();
  const router=useRouter();
  const client=getSupabaseBrowserClient();
  const [user,setUser]=useState<User|null>(null);
  const [trip,setTrip]=useState<GroupTrip|null>(null);
  const [role,setRole]=useState<TripRole>('member');
  const [suggestions,setSuggestions]=useState<ActivitySuggestion[]>([]);
  const [roster,setRoster]=useState<ActivityAttendee[]>([]);
  const [rosterError,setRosterError]=useState(false);
  const [accommodations,setAccommodations]=useState<TripAccommodation[]>([]);
  const [tab,setTab]=useState<Tab>('home');
  const [editor,setEditor]=useState<Editor|null>(null);
  const [message,setMessage]=useState('');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [coverEditRequested,setCoverEditRequested]=useState(false);
  const [crewRefresh,setCrewRefresh]=useState(0);
  const [routeEditRequested,setRouteEditRequested]=useState(false);
  const [weatherStopId,setWeatherStopId]=useState('');
  const canApprove=role==='owner'||role==='co_organizer';
  const unread=useTripChatUnread(client,trip?.id,user?.id);
  const cover=useTripCover(client,trip,user?.id);
  useRoamScrollReveal('.roam-trip',tab+':'+loading+':'+suggestions.length+':'+accommodations.length);
  useEffect(()=>{if(tab!=='crew'||!coverEditRequested)return;const frame=requestAnimationFrame(()=>{document.getElementById('trip-cover-settings')?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});setCoverEditRequested(false);});return()=>cancelAnimationFrame(frame);},[tab,coverEditRequested]);
  useEffect(()=>{if(tab!=='crew'||!routeEditRequested)return;const frame=requestAnimationFrame(()=>{document.getElementById('trip-city-stops')?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});setRouteEditRequested(false);});return()=>cancelAnimationFrame(frame);},[tab,routeEditRequested]);
  useEffect(()=>{const requested=new URLSearchParams(window.location.search).get('tab');if(requested&&tabs.some(t=>t.id===requested))setTab(requested as Tab);},[params.tripId]);

  async function refreshData(){
    if(!client)return;
    const [activities,stays]=await Promise.all([getTripSuggestions(client,params.tripId),getTripAccommodations(client,params.tripId)]);
    setSuggestions(activities);setAccommodations(stays);
    try{setRoster(await getActivityRoster(client,params.tripId));setRosterError(false);}catch{setRoster([]);setRosterError(true);}
  }
  useEffect(()=>{
    if(!client){setMessage('Supabase is not configured.');setLoading(false);return;}
    let active=true;
    async function load(){
      const {data:auth}=await client!.auth.getUser();
      if(!active)return;
      if(!auth.user){router.replace('/login');return;}
      setUser(auth.user);
      const {data:tripData,error}=await client!.from('trips').select('*').eq('id',params.tripId).single();
      if(!active)return;
      if(error||!tripData){setMessage('Trip not found or you do not have access.');setLoading(false);return;}
      setTrip(tripData);
      if(tripData.owner_id===auth.user.id)setRole('owner');
      else {const {data:membership}=await client!.from('trip_members').select('role').eq('trip_id',params.tripId).eq('user_id',auth.user.id).single();if(active)setRole(membership?.role==='co_organizer'?'co_organizer':'member');}
      try{await refreshData();}catch(error){if(active)setMessage(error instanceof Error?error.message:'Could not load trip details.');}
      if(active)setLoading(false);
    }
    void load();return()=>{active=false;};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[params.tripId,router,client]);
  async function runAction(action:()=>Promise<unknown>){
    setMessage('');setSaving(true);
    try{await action();await refreshData();}
    catch(error){setMessage(error instanceof Error?error.message:'Something went wrong.');}
    finally{setSaving(false);}
  }
  function openTab(next:Tab){setTab(next);setEditor(null);setMessage('');}
  function openEditor(value:Editor){setEditor(value);setMessage('');setTab(value.kind==='stay'?'stay':'plans');}
  async function afterSave(){
    setEditor(null);
    try{await refreshData();setMessage('Saved to your group trip.');}
    catch{setMessage('Saved, but the trip could not refresh. Reopen this trip to see the change.');}
  }
  if(loading)return <main className="dashboard container"><p>Loading your trip…</p></main>;
  if(!trip||!client||!user)return <main className="dashboard container"><Link href="/dashboard">← All trips</Link><p>{message||'Trip not available.'}</p></main>;
  const orderedStays=chronologicalStays(accommodations);
  const confirmed=orderedStays.filter(a=>a.status==='confirmed');
  const cityStops=trip.city_stops??[];
  const weatherStop=cityStops.find(stop=>stop.id===weatherStopId)??cityStops[0];
  const approved=suggestions.filter(a=>a.status==='approved');
  const pending=suggestions.filter(a=>a.status==='suggested');
  const stayPending=accommodations.filter(a=>a.status==='suggested');
  const cartagena=cover.fallback==='cartagena';
  const currentClient=client;
  const currentUser=user;

  function renderActivityCard(item:ActivitySuggestion,compact=false){
    const source=publicLink(item.source_url);
    const menu=safeRestaurantMenuUrl(item.menu_url);
    const votes=(item.experience_votes??[]).filter(v=>rosterError||roster.some(person=>person.user_id===v.user_id));
    const canEdit=canApprove||(item.created_by===currentUser.id&&item.status==='suggested');
    return <article key={item.id} className={'travel-card activity-card'+(compact?' compact-card':'')}>
      <TripPhoto key={item.image_path??'empty'} client={currentClient} path={item.image_path} kind="activity" alt={item.title} attribution={item.photo_attribution}/>
      <div className="travel-card-body"><div className="travel-card-top"><span className={'travel-pill '+item.status}>{item.status==='approved'?'Confirmed plan':item.status==='rejected'?'Not selected':'Open for voting'}</span>{canEdit&&!compact&&<button className="travel-icon-btn" aria-label={'Edit '+item.title} onClick={()=>openEditor({kind:'activity',existing:item})}><Pencil size={17}/></button>}</div>
        <h3 className="travel-card-title">{item.title}</h3>
        {item.city&&<p className="travel-meta"><MapPin size={15}/><span className="travel-location-value">{item.city}</span></p>}
        {item.location&&<p className="travel-meta"><MapPin size={15}/><span className="travel-location-value">{item.location}</span></p>}
        {item.duration&&<p className="travel-meta"><Clock size={15}/>{item.duration}</p>}
        {item.scheduled_date&&<p className="travel-meta"><CalendarDays size={15}/>{dateLabel(item.scheduled_date)}{item.scheduled_start_time?' · '+activityTimeLabel(item.scheduled_start_time)+(item.scheduled_end_time?' – '+activityTimeLabel(item.scheduled_end_time):'')+' local':''}</p>}
        <TravelCardDetails title={item.title} location={item.location} notes={item.notes} duration={item.duration} date={item.scheduled_date?dateLabel(item.scheduled_date):null}/>
        <div className="travel-card-price"><strong>{item.price_qualifier==='from'&&item.price_amount!=null?'From ':''}{priceLabel(item.price_amount,item.price_currency||'USD')}</strong>{item.price_amount!==null&&item.price_amount!==undefined&&<small>{(item.price_basis==='per_person'?' / person':item.price_basis==='total'?' group total':' · basis not specified')+(item.price_qualifier==='exact'?' · confirmed':item.price_qualifier==='from'?' · starting price':' · estimate')}</small>}</div>
        {(source||menu)&&<div className="travel-card-links">{source&&<a className="travel-source" target="_blank" rel="noopener noreferrer" href={source}>View source <ExternalLink size={14}/></a>}{menu&&<a className="travel-menu-link" target="_blank" rel="noopener noreferrer" href={menu}><UtensilsCrossed size={15}/> View menu <ExternalLink size={13}/></a>}</div>}
        <div className="travel-vote-summary" aria-label="Group votes">{(['yes','maybe','no'] as VoteChoice[]).map(choice=><span key={choice}>{choice==='yes'?(item.status==='approved'?'Going':'Interested'):choice==='maybe'?'Maybe':'Pass'} <b>{votes.filter(v=>v.choice===choice).length}</b></span>)}</div>
        {item.status!=='rejected'&&<ActivityAttendeeNames item={item} roster={roster} userId={currentUser.id}/>}
        {!compact&&item.status!=='rejected'&&<><div className="actions travel-votes">{(['yes','maybe','no'] as VoteChoice[]).map(choice=><button type="button" disabled={saving} aria-pressed={votes.some(v=>v.user_id===currentUser.id&&v.choice===choice)} key={choice} onClick={()=>void runAction(()=>voteOnActivity(currentClient,item.id,currentUser.id,choice))}>{choice==='yes'?(item.status==='approved'?'Going':'Interested'):choice==='maybe'?'Maybe':'Pass'}</button>)}</div>
          {canApprove&&item.status==='suggested'&&<div className="travel-review"><button disabled={saving} className="primary" onClick={()=>void runAction(()=>reviewActivity(currentClient,item.id,'approved'))}>Approve plan</button><button disabled={saving} className="travel-secondary" onClick={()=>void runAction(()=>reviewActivity(currentClient,item.id,'rejected'))}>Reject</button></div>}</>}
      </div></article>;
  }
  function renderStayCard(stay:TripAccommodation,compact=false){
    const canEdit=canApprove||(stay.added_by===currentUser.id&&stay.status==='suggested');
    const link=safeAccommodationListingUrl(stay.listing_url,stay.accommodation_type??'airbnb');
    const stayKind=stay.accommodation_type??'airbnb';
    return <article key={stay.id} className={'travel-card stay-card'+(compact?' compact-card':'')}>
      <TripPhoto key={stay.image_path??'empty'} client={currentClient} path={stay.image_path} kind="stay" alt={stay.name}/>
      <div className="travel-card-body"><div className="travel-card-top"><span className={'travel-pill '+stay.status}>{stay.status==='confirmed'?'Confirmed stay':stay.status==='rejected'?'Not selected':'Suggested stay'}</span><span className="travel-pill">{stayKind==='hotel'?'Hotel':stayKind==='airbnb'?'Airbnb':'Other stay'}</span>{canEdit&&!compact&&<button className="travel-icon-btn" aria-label={'Edit '+stay.name} onClick={()=>openEditor({kind:'stay',existing:stay})}><Pencil size={17}/></button>}</div>
        <h3 className="travel-card-title">{stay.name}</h3>{stay.city&&<p className="travel-meta"><MapPin size={15}/><span className="travel-location-value">{stay.city}</span></p>}{stay.address&&<p className="travel-meta"><MapPin size={15}/><span className="travel-location-value">{stay.address}</span></p>}
        <div className="travel-stay-facts" style={stayKind==='hotel'?{gridTemplateColumns:'repeat(2,minmax(0,1fr))'}:undefined}>{stayKind==='hotel'?<><span><BedDouble size={18}/><b>{stay.room_count??'—'}</b><small>Rooms booked</small></span><span><Users size={18}/><b>{stay.booked_guests??'—'}</b><small>Booked guests</small></span></>:<><span><BedDouble size={18}/><b>{stay.bedrooms??'—'}</b><small>Bedrooms</small></span><span><BedDouble size={18}/><b>{stay.beds??'—'}</b><small>Beds</small></span><span><House size={18}/><b>{stay.bathrooms??'—'}</b><small>Baths</small></span><span><Users size={18}/><b>{stay.guest_capacity==null?'—':String(stay.guest_capacity)+(stay.guest_capacity_at_least?'+':'')}</b><small>{stay.guest_capacity_at_least?'Listed guests':'Max guests'}</small></span></>}</div>{stayKind!=='hotel'&&stay.booked_guests!=null&&<p className="travel-meta"><Users size={15}/>{stay.booked_guests} guests on reservation</p>}
        {(stay.check_in||stay.check_out)&&<div className="travel-dates"><span>Check-in <strong>{dateLabel(stay.check_in)}{stay.check_in_time?' · '+timeLabel(stay.check_in_time):''}</strong></span><span>Check-out <strong>{dateLabel(stay.check_out)}{stay.check_out_time?' · '+timeLabel(stay.check_out_time):''}</strong></span></div>}
        <div className="travel-card-price"><strong>{priceLabel(stay.total_price,stay.price_currency||'USD')}</strong>{stay.total_price!==null&&stay.total_price!==undefined&&<small> total stay</small>}</div>
        <TravelCardDetails title={stay.name} location={stay.address} notes={stay.notes}/>
        {link&&<a className="travel-source" href={link} target="_blank" rel="noopener noreferrer">{stayKind==='airbnb'?'View Airbnb listing':'View property'} <ExternalLink size={14}/></a>}
        {!compact&&canApprove&&stay.status==='suggested'&&<div className="travel-review"><button className="primary" disabled={saving} onClick={()=>void runAction(()=>reviewAccommodation(currentClient,stay.id,'confirmed'))}>Confirm stay</button><button disabled={saving} className="travel-secondary" onClick={()=>void runAction(()=>reviewAccommodation(currentClient,stay.id,'rejected'))}>Reject</button></div>}
      </div></article>;
  }
  return <main className="roam-trip">
    <div className="roam-trip-inner">
      <header className="travel-nav"><Link className="brand" href="/dashboard"><span className="brandmark">✳</span> roam<span className="branddot">.</span></Link><Link className="travel-back" href="/dashboard"><ArrowLeft size={16}/> All trips</Link></header>
      <section className={'travel-hero '+(cartagena?'cartagena':'')} style={tripCoverBackground(cover.imageUrl,'hero')}><div className="travel-hero-content"><div className="travel-hero-top"><span className="travel-hero-kicker">YOUR GROUP GETAWAY</span><span className="travel-role"><Users size={15}/>{role==='co_organizer'?'Co-organizer':role==='owner'?'Trip owner':'Traveler'}</span></div><div><span className="travel-hero-sub">Your next adventure</span><h1>{trip.title}</h1><p><MapPin size={17}/>{trip.destination}</p><p><CalendarDays size={17}/>{trip.start_date?dateLabel(trip.start_date)+(trip.end_date?' – '+dateLabel(trip.end_date):''):'Trip dates to be decided'}</p></div><div className="travel-hero-cover-controls"><TripCoverCredit cover={cover} className="travel-hero-caption"/>{role==='owner'&&<button type="button" className="travel-hero-edit-cover" onClick={()=>{openTab('crew');setCoverEditRequested(true);}}><Pencil size={15}/> Change cover</button>}</div></div></section>
      <nav className="travel-tabs" aria-label="Trip navigation">{tabs.map(({id,label,icon:Icon})=><button type="button" className={id===tab?'active':''} aria-current={id===tab?'page':undefined} key={id} onClick={()=>openTab(id)}><Icon size={20}/><span>{label}</span>{id==='chat'&&unread>0&&<b className="travel-unread" aria-label={unread+' unread messages'}>{unread>99?'99+':unread}</b>}</button>)}</nav>
      {message&&<p className="notice travel-notice" role="status">{message}</p>}
      {tab==='home'&&<section className="travel-content">
        <div className="travel-section-title"><div><span className="roam-eyebrow">THE GOOD STUFF STARTS HERE</span><h2>Your trip at a glance.</h2><p>Everything you and your crew are planning, in one place.</p></div></div>
        <div className="travel-stats"><button onClick={()=>openTab('stay')}><House size={23}/><span><small>Your stays</small><strong>{confirmed.length?confirmed.length+' confirmed':stayPending.length?stayPending.length+' option'+(stayPending.length===1?'':'s'):'Not selected'}</strong></span><ArrowRight size={18}/></button><button onClick={()=>openTab('plans')}><Compass size={23}/><span><small>Confirmed plans</small><strong>{approved.length}</strong></span><ArrowRight size={18}/></button><button onClick={()=>openTab('plans')}><CircleCheck size={23}/><span><small>Waiting for votes</small><strong>{pending.length}</strong></span><ArrowRight size={18}/></button></div>
        <TripAnnouncementSummary client={client} tripId={trip.id} userId={user.id} onOpen={()=>openTab('chat')}/>
        <TripActivityBoard activities={suggestions} roster={roster} userId={user.id} busy={saving} rosterError={rosterError} onRefresh={()=>void runAction(async()=>{})} onVote={(id,choice)=>void runAction(()=>voteOnActivity(currentClient,id,currentUser.id,choice))} onSaveName={async name=>{if(name.includes('@'))throw new Error('Enter your name, not an email address.');const saved=await saveOwnChatName(currentClient,currentUser.id,name);setRoster(previous=>previous.map(person=>person.user_id===currentUser.id?{...person,display_name:saved}:person));}}/>
        <TripCityRoute stops={cityStops} onEdit={role==='owner'?()=>{openTab('crew');setRouteEditRequested(true);}:undefined}/>
        {cityStops.length>0&&<label className="travel-field roam-weather-city">Weather for city stop<select value={weatherStop?.id??''} onChange={event=>setWeatherStopId(event.target.value)}>{cityStops.map((stop,index)=><option key={stop.id} value={stop.id}>{index+1}. {stop.city}</option>)}</select></label>}
        {!weatherStop&&exactDestinationArea(trip.destination)?<div className="travel-empty"><Compass size={32}/><div><h3>Weather along your route</h3><p>Add a city stop for a location-specific forecast. We won&apos;t guess the weather for an entire country or region.</p></div>{role==='owner'&&<button className="travel-secondary" onClick={()=>{openTab('crew');setRouteEditRequested(true);}}>Add city stops</button>}</div>:<TripWeather destination={weatherStop?.city??trip.destination} startDate={weatherStop?weatherStop.start_date:trip.start_date} endDate={weatherStop?weatherStop.end_date:trip.end_date}/>}
        <TripFlightBoard key={trip.id+user.id} client={client} tripId={trip.id} userId={user.id}/>
        <div className="travel-section-title"><div><span className="roam-eyebrow">WHERE YOU’LL STAY</span><h2>Your group accommodations</h2></div><button className="travel-secondary" onClick={()=>openTab('stay')}>View stays <ArrowRight size={16}/></button></div>
        {confirmed.length?<TravelCardCarousel label="Confirmed stays">{confirmed.map(stay=>renderStayCard(stay,true))}</TravelCardCarousel>:<div className="travel-empty"><House size={33}/><div><h3>{stayPending.length?'Your crew is choosing a stay':'Find your home away from home'}</h3><p>{stayPending.length?'Compare suggestions and confirm each stay you have chosen.':'Suggest a property or bring in your booking confirmation.'}</p></div><button className="primary" onClick={()=>openEditor({kind:'stay'})}><Plus size={17}/> Add a stay</button></div>}
        <div className="travel-section-title"><div><span className="roam-eyebrow">MEMORIES IN THE MAKING</span><h2>Discover your plans</h2></div><button className="travel-secondary" onClick={()=>openTab('plans')}>All plans <ArrowRight size={16}/></button></div>
        {suggestions.filter(i=>i.status!=='rejected').length?<TravelCardCarousel label="Preview plans">{[...approved,...pending].map(item=>renderActivityCard(item,true))}</TravelCardCarousel>:<div className="travel-empty"><Compass size={33}/><div><h3>Great adventures start with an idea</h3><p>Share an excursion, restaurant or activity with your crew.</p></div><button className="primary" onClick={()=>openEditor({kind:'activity'})}><Plus size={17}/> Suggest activity</button></div>}
        <div className="travel-section-title"><div><span className="roam-eyebrow">YOUR OTHER RESERVATIONS</span><h2><Plane size={24}/> Personal bookings</h2></div></div>
        <PersonalBookings client={client} tripId={params.tripId} userId={user.id}/>
      </section>}
      {tab==='stay'&&<section className="travel-content"><div className="travel-section-title"><div><span className="roam-eyebrow">STAY TOGETHER</span><h2>Find your home bases.</h2><p>Plan multiple Airbnbs, hotels and other stays across your route.</p></div><button className="primary" onClick={()=>openEditor({kind:'stay'})}><Plus size={18}/> Add accommodation</button></div>
        {editor?.kind==='stay'&&<TravelDetailsForm key={editor.existing?.id??'new-stay'} kind="stay" existing={editor.existing} client={client} tripId={params.tripId} userId={user.id} tripStartDate={trip.start_date} tripEndDate={trip.end_date} tripTitle={trip.title} cityStops={cityStops} onCancel={()=>setEditor(null)} onSave={async value=>{if(editor.existing)await updateAccommodation(client,editor.existing.id,value);else await suggestAccommodation(client,params.tripId,user.id,value);await afterSave();}}/>}
        {accommodations.length?<TravelCardCarousel label="Accommodations">{orderedStays.map(stay=>renderStayCard(stay))}</TravelCardCarousel>:!editor&&<div className="travel-empty"><House size={36}/><div><h3>No properties yet</h3><p>Add an Airbnb, hotel booking, or another accommodation suggestion.</p></div></div>}
      </section>}
      {tab==='plans'&&<section className="travel-content"><div className="travel-section-title"><div><span className="roam-eyebrow">THE ADVENTURE AWAITS</span><h2>Ideas worth sharing.</h2><p>Suggest excursions, vote together, and turn ideas into plans.</p></div><button className="primary" onClick={()=>openEditor({kind:'activity'})}><Plus size={18}/> Suggest activity</button></div>
        {editor?.kind==='activity'&&<TravelDetailsForm key={editor.existing?.id??'new-activity'} kind="activity" existing={editor.existing} client={client} tripId={params.tripId} userId={user.id} tripStartDate={trip.start_date} tripEndDate={trip.end_date} tripTitle={trip.title} cityStops={cityStops} onCancel={()=>setEditor(null)} onSave={async value=>{if(editor.existing)await updateActivity(client,editor.existing.id,value);else await suggestActivity(client,params.tripId,user.id,value);await afterSave();}}/>}
        <TripActivityBoard activities={suggestions} roster={roster} userId={user.id} busy={saving} rosterError={rosterError} onRefresh={()=>void runAction(async()=>{})} onVote={(id,choice)=>void runAction(()=>voteOnActivity(currentClient,id,currentUser.id,choice))} onSaveName={async name=>{if(name.includes('@'))throw new Error('Enter your name, not an email address.');const saved=await saveOwnChatName(currentClient,currentUser.id,name);setRoster(previous=>previous.map(person=>person.user_id===currentUser.id?{...person,display_name:saved}:person));}}/>
        {suggestions.length?<TravelCardCarousel label="Activities">{[...approved,...pending,...suggestions.filter(x=>x.status==='rejected')].map(item=>renderActivityCard(item))}</TravelCardCarousel>:!editor&&<div className="travel-empty"><Compass size={36}/><div><h3>No activities suggested yet</h3><p>Add an excursion link or details to kick things off.</p></div></div>}
      </section>}
      {tab==='money'&&<section className="travel-content"><TripMoney key={trip.id+user.id} client={client} tripId={trip.id} userId={user.id} confirmedStays={confirmed} canApprove={canApprove}/></section>}
      {tab==='chat'&&<section className="travel-content"><TripChat key={trip.id+user.id} client={client} tripId={trip.id} userId={user.id} canAnnounce={canApprove} tripTitle={trip.title} onAnnouncementPosted={process.env.NEXT_PUBLIC_ROAM_VAPID_KEY?(id)=>dispatchAnnouncementPush(trip.id,id):undefined}/><TripPush client={client} tripId={trip.id} userId={user.id}/></section>}
      {tab==='crew'&&<section className="travel-content"><div className="travel-section-title"><div><span className="roam-eyebrow">BETTER TOGETHER</span><h2>Your travel crew.</h2><p>Manage your trip, invitations and traveler roles.</p></div></div><div className="travel-crew-grid"><TripMembers key={trip.id+':'+crewRefresh} client={client} tripId={params.tripId} isOwner={role==='owner'}/>{role==='owner'&&<TripInvitations client={client} tripId={params.tripId} ownerId={user.id}/>}</div>{role==='owner'&&<><TripShareInvites client={client} tripId={trip.id} onApproved={()=>setCrewRefresh(n=>n+1)}/><TripSettings client={client} trip={trip} onSaved={setTrip}/><TripDelete key={trip.id} client={client} trip={trip} userId={user.id} onDeleted={()=>router.replace('/dashboard')}/></>}</section>}
      <footer className="travel-footer"><span>✳ roam.</span> Made for the moments that matter.</footer>
    </div>
  </main>;
}
