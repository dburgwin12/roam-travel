'use client';
import {useEffect,useRef,useState} from 'react';
import BookingImportDropzone from '@/components/BookingImportDropzone';
import {parseFlightImport,type ImportedFlight} from '@/lib/flight-import';
import type {FlightDirection} from '@/lib/flight-board';
type Props={onSelect:(candidate:ImportedFlight,direction:FlightDirection)=>void; onCancel:()=>void};
export default function FlightImportPanel({onSelect,onCancel}:Props){
  const [text,setText]=useState('');
  const [candidates,setCandidates]=useState<ImportedFlight[]>([]);
  const [selected,setSelected]=useState<number|null>(null);
  const [direction,setDirection]=useState<FlightDirection|''>('');
  const [progress,setProgress]=useState('');
  const [notice,setNotice]=useState('');
  const active=useRef(true);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  function parse(raw:string){
    if(!active.current)return;
    const found=parseFlightImport(raw);
    setCandidates(found);setSelected(found.length===1?0:null);setDirection('');setText('');
    setNotice(found.length?'Review the extracted fields. Missing or uncertain details are left blank.':'No flight segment found. Try a clearer itinerary or enter the details manually.');
  }
  async function importFile(files:File[],pdf:boolean){
    setNotice('');setCandidates([]);setSelected(null);setDirection('');setText('');
    setProgress('Reading locally…');
    const update=(status:string)=>{if(active.current)setProgress(status);};
    try{
      const {recognizeBookingScreenshotPages}=await import('@/lib/booking-ocr');
      if(pdf){
        const {readBookingPdf}=await import('@/lib/pdf-confirmation');
        const result=await readBookingPdf(files[0],update,recognizeBookingScreenshotPages,undefined,false);
        parse(result.text);
      }else parse((await recognizeBookingScreenshotPages(files,update)).join('\n\n'));
    }catch{if(active.current)setNotice('Could not read that document. Try a clearer PDF, screenshot or copied itinerary text.');}
    finally{if(active.current)setProgress('');}
  }
  return <section className="flight-panel flight-editor" aria-label="Import flight itinerary">
    <header className="flight-panel-head"><div><span className="roam-eyebrow">IMPORT ITINERARY</span><h3>Read your flight details</h3></div><button type="button" className="travel-secondary" onClick={onCancel}>Cancel</button></header>
    <p className="flight-hint">Your PDF, screenshots and copied text are read on this device, never uploaded or retained. Check the results before saving. Flight schedules, terminals and gates can change.</p>
    <BookingImportDropzone busy={Boolean(progress)} progress={progress} onPdf={file=>importFile([file],true)} onScreenshots={files=>importFile(files,false)}/>
    <label className="travel-field">Or paste flight itinerary text<textarea rows={5} autoComplete="off" spellCheck={false} maxLength={100000} disabled={Boolean(progress)} value={text} onChange={e=>setText(e.target.value)} placeholder="Paste the departure and arrival details here."/></label>
    <button type="button" className="travel-secondary" disabled={!text.trim()||Boolean(progress)} onClick={()=>parse(text)}>Read pasted itinerary</button>
    {notice&&<p role="status" className="flight-hint">{notice}</p>}
    {candidates.length>0&&<div className="travel-form">
      <p>{candidates.length>1?'Multiple flight segments found. Choose the leg relevant to your trip. Import each leg separately if needed.':'One possible flight found.'}</p>
      {candidates.map((candidate,i)=><label className="flight-share-check" key={i}><input type="radio" name="imported-segment" checked={selected===i} onChange={()=>setSelected(i)}/><span><b>{candidate.flightNumber||'Flight '+(i+1)} · {candidate.origin||'?'} → {candidate.destination||'?'}</b><small>{candidate.departureDate||'Date missing'} {candidate.departureTime||''} → {candidate.arrivalDate||'Date missing'} {candidate.arrivalTime||''}</small></span></label>)}
      <label className="travel-field">Direction relative to this trip<select value={direction} onChange={e=>setDirection(e.target.value as FlightDirection|'')}><option value="">Choose direction</option><option value="arrival">Arrival into destination</option><option value="departure">Departure from destination</option></select></label>
      <button type="button" className="primary" disabled={selected===null||!direction||Boolean(progress)} onClick={()=>{if(selected!==null&&direction)onSelect(candidates[selected],direction);}}>Review selected flight</button>
    </div>}
  </section>;
}
