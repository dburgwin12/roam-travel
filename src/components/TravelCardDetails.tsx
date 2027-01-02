'use client';
import { useId,useRef } from 'react';
import { ArrowUpRight, X } from 'lucide-react';

type Props={title:string;location?:string|null;notes?:string|null;duration?:string|null;date?:string|null};

/** Keep cards the same footprint while leaving the full description accessible. */
export default function TravelCardDetails({title,location,notes,duration,date}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const heading=useId();
  const text=notes?.trim();
  // A concise card with no additional notes does not need an extra action.
  if(!text&&title.length<=40&&(location?.length??0)<=60&&(duration?.length??0)<=40)return null;
  return <div className="travel-card-details">
    {text&&<p className="travel-notes travel-notes-preview">{text}</p>}
    <button type="button" className="travel-detail-trigger" onClick={()=>dialog.current?.showModal()} aria-label={(text?'Read more about ':'View details for ')+title}>{text?'Read more':'View details'} <ArrowUpRight size={14} aria-hidden/></button>
    <dialog ref={dialog} className="travel-detail-dialog" aria-labelledby={heading} onClick={event=>{if(event.target===event.currentTarget){const rect=event.currentTarget.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)event.currentTarget.close();}}}>
      <div className="travel-detail-header"><span className="roam-eyebrow">THE DETAILS</span><button autoFocus type="button" className="travel-icon-btn" aria-label="Close details" onClick={()=>dialog.current?.close()}><X size={19}/></button></div>
      <h2 id={heading}>{title}</h2>
      {location&&<p className="travel-detail-location">{location}</p>}
      {duration&&<p className="travel-detail-location">{duration}</p>}
      {date&&<p className="travel-detail-location">{date}</p>}
      {text?<p className="travel-notes travel-notes-full">{text}</p>:<p className="travel-notes travel-notes-full">No additional notes yet.</p>}
    </dialog>
  </div>;
}
