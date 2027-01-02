'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ArrowRight, CalendarDays, Eye, EyeOff, LockKeyhole, MapPin, Pencil, PlaneLanding, PlaneTakeoff, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import {
  flightEvent, groupFlightBoard, localFlightDate, localFlightTime, safeFlightName, suggestPickupGroups, validateFlightDraft,
  type FlightDirection, type FlightDraft, type FlightPerson, type TripFlight,
} from '@/lib/flight-board';
import { FlightBoardAccessError, deleteFlight, getOwnFlightCode, loadFlightBoard, saveFlight } from '@/lib/trip-flights';
import { saveOwnChatName } from '@/lib/trip-chat';
import './trip-flight-board.css';
import FlightImportPanel from '@/components/FlightImportPanel';
import type {ImportedFlight} from '@/lib/flight-import';

type Props={client:SupabaseClient;tripId:string;userId:string};
const EMPTY={people:[] as FlightPerson[],flights:[] as TripFlight[]};
const newDraft=():FlightDraft=>({
  id:crypto.randomUUID(),direction:'arrival',airline:'',flightNumber:'',origin:'',destination:'',
  departureDate:'',departureTime:'',arrivalDate:'',arrivalTime:'',terminal:'',departureTerminal:'',arrivalTerminal:'',departureGate:'',arrivalGate:'',share:false,confirmationCode:'',
});

export default function TripFlightBoard({client,tripId,userId}:Props){
  const [board,setBoard]=useState(EMPTY);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [importing,setImporting]=useState(false);
  const [draft,setDraft]=useState<FlightDraft|null>(null);
  const [editing,setEditing]=useState(false);
  const [showCode,setShowCode]=useState(false);
  const [deleteId,setDeleteId]=useState<string|null>(null);
  const [nameEditor,setNameEditor]=useState(false);
  const [nameDraft,setNameDraft]=useState('');
  const [pollError,setPollError]=useState('');
  const requestId=useRef(0);
  const invalidateRequest=useCallback(()=>{requestId.current++;},[]);
  const refresh=useCallback(async()=>{
    const request=++requestId.current;
    if(!userId)throw new FlightBoardAccessError();
    try{
      const result=await loadFlightBoard(client,tripId);
      if(request===requestId.current){setBoard(result);setPollError('');}
    } catch(e) {
      if(request!==requestId.current)return;
      if(e instanceof FlightBoardAccessError){
        // Revocation is not a transient outage: clear cached shared flights and
        // any private edit draft when the server denies current trip access.
        setBoard(EMPTY);setDraft(null);setImporting(false);setShowCode(false);setDeleteId(null);
      }
      throw e;
    }
  },[client,tripId,userId]);
  useEffect(()=>{
    let active=true,polling=false;
    setLoading(true);setError('');setPollError('');setBoard(EMPTY);setDraft(null);setImporting(false);
    void refresh().catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not load the flight board.');})
      .finally(()=>{if(active)setLoading(false);});
    // The board is a private on-demand snapshot: no Realtime subscription,
    // no private-code fetch, no edit reset on an ordinary refresh.
    const poll=()=>{
      if(!active||polling||document.visibilityState!=='visible')return;
      polling=true;
      void refresh().catch(e=>{
        if(active)setPollError(e instanceof FlightBoardAccessError?e.message:'Could not refresh the flight board. Schedules may be stale.');
      }).finally(()=>{polling=false;});
    };
    const timer=window.setInterval(poll,15000);
    window.addEventListener('focus',poll);
    document.addEventListener('visibilitychange',poll);
    return()=>{active=false;invalidateRequest();window.clearInterval(timer);window.removeEventListener('focus',poll);document.removeEventListener('visibilitychange',poll);};
  },[refresh,invalidateRequest]);
  const people=useMemo(()=>new Map(board.people.map(p=>[p.user_id,safeFlightName(p.display_name)])),[board.people]);
  const ownName=people.get(userId)||'';
  const name=(id:string)=>people.get(id)||(id===userId?'You':`Traveler ${id.slice(0,6)}`);
  const groups=useMemo(()=>groupFlightBoard(board.flights),[board.flights]);
  const pickupGroups=useMemo(()=>suggestPickupGroups(board.flights),[board.flights]);

  async function run(action:()=>Promise<void>,success:string,after?:()=>void){
    if(busy)return;
    setBusy(true);setError('');setMessage('');
    try{
      await action();after?.();
      try{await refresh();setMessage(success);}catch{setError(success+' Refresh the board to see the latest details.');}
    }catch(e){setError(e instanceof Error?e.message:'Could not complete the flight-board action.');}
    finally{setBusy(false);}
  }
  function add(){
    setImporting(false);
    setDraft(newDraft());setEditing(false);setShowCode(false);setDeleteId(null);setError('');setMessage('');
    if(!ownName){setNameDraft('');setNameEditor(true);}
  }
  async function edit(item:TripFlight){
    if(busy||importing||draft||item.traveler_id!==userId)return;
    setBusy(true);setError('');setMessage('');
    try{
      // If the code cannot be retrieved, do not open a partial draft that
      // might accidentally clear a previously saved private code.
      const code=await getOwnFlightCode(client,tripId,item.id);
      setImporting(false);
      setDraft({id:item.id,direction:item.direction,airline:item.airline,flightNumber:item.flight_number,
        origin:item.origin_iata,destination:item.destination_iata,departureDate:item.departure_date,departureTime:item.departure_time.slice(0,5),
        arrivalDate:item.arrival_date,arrivalTime:item.arrival_time.slice(0,5),terminal:item.terminal??'',departureTerminal:item.departure_terminal??(item.direction==='departure'?item.terminal??'':''),arrivalTerminal:item.arrival_terminal??(item.direction==='arrival'?item.terminal??'':''),departureGate:item.departure_gate??'',arrivalGate:item.arrival_gate??'',share:item.share_with_group,confirmationCode:code});
      setEditing(true);setShowCode(false);setDeleteId(null);
    }catch{setError('Could not open your flight and its private confirmation. Refresh and try again.');}
    finally{setBusy(false);}
  }
  const change=<K extends keyof FlightDraft>(key:K,value:FlightDraft[K])=>setDraft(current=>current?{...current,[key]:value}:current);
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!draft)return;
    const current=draft;
    void run(async()=>{
      if(current.share&&!ownName)throw new Error('Choose a display name before sharing your flight.');
      await saveFlight(client,tripId,validateFlightDraft({...current,terminal:(current.direction==='arrival'?current.arrivalTerminal:current.departureTerminal)??''}));
    },editing?'Flight updated.':'Flight saved.',()=>{setDraft(null);setShowCode(false);});
  }
  function saveName(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    void run(async()=>{await saveOwnChatName(client,userId,nameDraft);},'Display name updated.',()=>setNameEditor(false));
  }
  const field=(key:keyof FlightDraft,label:string,placeholder:string,type='text',maxLength?:number)=> <label className="travel-field">{label}<input type={type} placeholder={placeholder} value={String(draft?.[key]??'')} maxLength={maxLength} required={!['terminal','arrivalTerminal','departureTerminal','arrivalGate','departureGate'].includes(key)} step={type==='time'?60:undefined} onChange={e=>change(key,e.target.value)}/></label>;
  return <section className="flight-board" aria-label="Flight board">
    <div className="travel-section-title flight-title"><div><span className="roam-eyebrow">GETTING THERE TOGETHER</span><h2><PlaneLanding size={27}/> Flight board.</h2><p>See when your crew arrives and leaves. Import an itinerary or add your flight manually and choose whether to share it. Schedules are traveler-entered, not live flight status.</p></div>
      <div className="flight-actions"><button type="button" className="travel-secondary" disabled={busy||loading} onClick={()=>void run(async()=>{},'Flight board refreshed.')}><RefreshCw size={15}/> Refresh</button><button type="button" className="primary" disabled={busy||loading||!board.people.length||importing||Boolean(draft)} onClick={add}><Plus size={16}/> Add flight</button><button type="button" className="travel-secondary" disabled={busy||loading||!board.people.length||Boolean(draft)||importing} onClick={()=>{setImporting(true);setError('');setMessage('');}}>Import flight</button></div></div>
    {error&&<p className="notice" role="alert">{error}</p>}{pollError&&<p className="notice" role="status">{pollError}</p>}{message&&<p className="notice" role="status">{message}</p>}
    {loading&&<p className="flight-panel" role="status">Loading flight board…</p>}
    {!loading&&board.people.length>0&&<>
      <div className="flight-profile flight-panel"><div><Users size={20}/><span>Travel profile <b>{ownName||'Choose your name'}</b><small>The display name is visible only to your trip crew. Use a name, not your email.</small></span></div>
      <button type="button" className="travel-secondary" disabled={busy} onClick={()=>{setNameDraft(ownName);setNameEditor(!nameEditor);}}>{ownName?'Edit name':'Set name'}</button></div>
      {nameEditor&&<form className="flight-panel travel-form flight-name-editor" onSubmit={saveName}>
        <label className="travel-field">Your display name<input value={nameDraft} required maxLength={60} placeholder="What should your crew call you?" onChange={e=>setNameDraft(e.target.value)}/></label>
        <p className="flight-hint">This also updates your display name in the crew chat and money ledger.</p>
        <div className="flight-actions"><button className="primary" disabled={busy||!safeFlightName(nameDraft)}>Save name</button><button type="button" className="travel-secondary" disabled={busy} onClick={()=>setNameEditor(false)}>Cancel</button></div>
      </form>}
      {importing&&<FlightImportPanel onCancel={()=>setImporting(false)} onSelect={(candidate:ImportedFlight,direction:FlightDirection)=>{
        add();setDraft({...newDraft(),...candidate,direction,share:false,confirmationCode:candidate.confirmationCode??''});
        setMessage('Imported flight details. Verify each field, fill in anything missing, and choose whether to share before saving.');
      }}/>}
      {draft&&<section className="flight-panel flight-editor" aria-label={editing?'Edit flight':'Add flight'}>
        <header className="flight-panel-head"><div><span className="roam-eyebrow">YOUR FLIGHT DETAILS</span><h3>{editing?'Edit your flight':'Add your flight'}</h3></div><button type="button" className="travel-secondary" disabled={busy} onClick={()=>{setDraft(null);setShowCode(false);}}>Cancel</button></header>
        <form className="travel-form" onSubmit={submit}>
          <label className="travel-field">Direction relative to this trip<select value={draft.direction} onChange={e=>change('direction',e.target.value as FlightDirection)}><option value="arrival">Arrival into destination</option><option value="departure">Departure from destination</option></select></label>
          <div className="travel-fields-two">{field('airline','Airline','American Airlines','text',80)}{field('flightNumber','Flight number','AA123','text',12)}</div>
          <div className="travel-fields-two">{field('origin','Origin airport (IATA)','DFW','text',3)}{field('destination','Destination airport (IATA)','CTG','text',3)}</div>
          <div className="flight-date-box"><h4><PlaneTakeoff size={17}/> Departure at origin airport</h4><div className="travel-fields-two">{field('departureDate','Local departure date','','date')}{field('departureTime','Local departure time','','time')}</div></div>
          <div className="flight-date-box"><h4><PlaneLanding size={17}/> Arrival at destination airport</h4><div className="travel-fields-two">{field('arrivalDate','Local arrival date','','date')}{field('arrivalTime','Local arrival time','','time')}</div></div>
          <p className="flight-hint">Enter the times printed on your ticket in each airport’s local time zone. Include the arrival date, even when it differs from departure.</p>
          <div className="travel-fields-two">{field('departureTerminal','Departure terminal (optional)','2','text',30)}{field('departureGate','Departure gate (optional)','B14','text',30)}</div><div className="travel-fields-two">{field('arrivalTerminal','Arrival terminal (optional)','1','text',30)}{field('arrivalGate','Arrival gate (optional)','A3','text',30)}</div>
          <label className="flight-share-check"><input type="checkbox" checked={draft.share} onChange={e=>change('share',e.target.checked)}/><span><b>Share flight details with my trip crew</b><small>Share your name, flight number, airports and schedule for pickup coordination. Unchecked means only you can see this flight.</small></span></label>
          <div className="flight-secret-box"><span><LockKeyhole size={19}/><b>Private confirmation code (optional)</b></span><p className="flight-hint">Only you may retrieve this code. It is stored separately, never shown in the shared flight board, even to the trip owner.</p><div className="flight-secret-field"><input aria-label="Private confirmation code" type={showCode?'text':'password'} autoComplete="off" autoCapitalize="characters" maxLength={20} value={draft.confirmationCode} onChange={e=>change('confirmationCode',e.target.value)} placeholder="Optional booking reference"/><button type="button" className="travel-secondary" aria-label={showCode?'Hide private confirmation code':'Show private confirmation code'} onClick={()=>setShowCode(!showCode)}>{showCode?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></div>
          <button type="submit" className="primary" disabled={busy||(draft.share&&!ownName)}>{busy?'Saving…':editing?'Save changes':'Save flight'}</button>
          {draft.share&&!ownName&&<p className="flight-hint">Set a display name above to share this flight.</p>}
        </form>
      </section>}

      {pickupGroups.length>0&&<section className="flight-pickups flight-panel"><header className="flight-panel-head"><div><span className="roam-eyebrow">POSSIBLE PICKUP GROUPS</span><h3><Users size={23}/> Arriving close together</h3></div></header><p className="flight-hint">Only shared arrivals at the same airport and local date, within a 90-minute window. Verify updated flight times before making arrangements.</p>{pickupGroups.map(group=><article key={group.airport+group.date+group.firstTime} className="flight-pickup-row"><span><MapPin size={16}/><b>{group.airport}</b> · {localFlightDate(group.date)}</span><strong>{group.travelerCount} travelers · {localFlightTime(group.firstTime)} – {localFlightTime(group.lastTime)}</strong><div>{group.flights.map(flight=><small key={flight.id}>{name(flight.traveler_id)} · {flight.flight_number} at {localFlightTime(flight.arrival_time)}</small>)}</div></article>)}</section>}
      {(['arrival','departure'] as FlightDirection[]).map(direction=>{
        const filtered=groups.filter(group=>group.direction===direction);
        return <section key={direction} className="flight-panel flight-section" aria-label={direction==='arrival'?'Flight arrivals':'Flight departures'}>
          <header className="flight-panel-head"><h3>{direction==='arrival'?<PlaneLanding size={24}/>:<PlaneTakeoff size={24}/>} {direction==='arrival'?'Arrivals':'Departures'}</h3><span className="flight-tag">{filtered.reduce((sum,g)=>sum+g.flights.length,0)} flights</span></header>
          {filtered.length===0?<p className="flight-empty">No {direction==='arrival'?'arrivals':'departures'} added yet. You can add a private flight or share it with your crew.</p>:filtered.map(group=><div className="flight-day" key={group.airport+group.date}><h4><MapPin size={16}/> {group.airport} <span><CalendarDays size={15}/> {localFlightDate(group.date)}</span></h4>{group.flights.map(flight=><article className="flight-row" key={flight.id}>
            <div className="flight-row-main"><div className="flight-row-identity"><b>{name(flight.traveler_id)}{flight.traveler_id===userId&&ownName?' (you)':''}</b><span className={'flight-tag '+(flight.share_with_group?'flight-shared':'')}>{flight.share_with_group?'Shared':'Private'}</span></div><strong>{flight.airline} · {flight.flight_number}</strong><span className="flight-route">{flight.origin_iata}<ArrowRight size={17}/>{flight.destination_iata}</span><small>Depart {localFlightDate(flight.departure_date)} · {localFlightTime(flight.departure_time)} at {flight.origin_iata}{flight.departure_terminal?' · Terminal '+flight.departure_terminal:''}{flight.departure_gate?' · Gate '+flight.departure_gate:''}</small><small>Arrive {localFlightDate(flight.arrival_date)} · {localFlightTime(flight.arrival_time)} at {flight.destination_iata}{flight.arrival_terminal?' · Terminal '+flight.arrival_terminal:''}{flight.arrival_gate?' · Gate '+flight.arrival_gate:''}</small></div>
            <div className="flight-row-time"><small>{direction==='arrival'?'Arrives locally':'Departs locally'}</small><b>{localFlightTime(flightEvent(flight).time)}</b>{(flight.direction==='arrival'?flight.arrival_terminal??flight.terminal:flight.departure_terminal??flight.terminal)&&<span>Terminal {(flight.direction==='arrival'?flight.arrival_terminal??flight.terminal:flight.departure_terminal??flight.terminal)?.replace(/^terminal\s+/i,'')}</span>}{(flight.direction==='arrival'?flight.arrival_gate:flight.departure_gate)&&<span>Gate {flight.direction==='arrival'?flight.arrival_gate:flight.departure_gate}</span>}
              {flight.traveler_id===userId&&<div className="flight-actions flight-row-actions">{deleteId===flight.id?<><button type="button" className="travel-secondary" disabled={busy} onClick={()=>void run(()=>deleteFlight(client,tripId,flight.id),'Flight removed.',()=>setDeleteId(null))}>Confirm remove</button><button type="button" className="travel-secondary" disabled={busy} onClick={()=>setDeleteId(null)}>Cancel</button></>:<><button type="button" className="travel-secondary" disabled={busy||importing||Boolean(draft)} aria-label={'Edit '+flight.flight_number} onClick={()=>void edit(flight)}><Pencil size={16}/> Edit</button><button type="button" className="travel-secondary" disabled={busy} aria-label={'Remove '+flight.flight_number} onClick={()=>setDeleteId(flight.id)}><Trash2 size={16}/></button></>}</div>}
            </div>
          </article>)}</div>)}
        </section>;
      })}
      <p className="flight-hint flight-footer-note"><LockKeyhole size={15}/> Flights are private unless explicitly shared with current trip members. Confirmation codes never appear on this board.</p>
    </>}
  </section>;
}
