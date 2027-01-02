'use client';
import { FormEvent, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FileText, ImagePlus, Link2, Sparkles } from 'lucide-react';
import { classifyTravelUrl, parseTravelDetails, importedPricing, importedStayCapacity } from '@/lib/travel-import';
import { importPublicActivity } from '@/lib/public-activity-import';
import { uploadTripPhoto, removeTripPhoto } from '@/lib/trip-photos';
import type { ActivitySuggestion, NewActivity, PriceBasis } from '@/types/trips';
import type { NewAccommodation, TripAccommodation } from '@/types/accommodations';

type Props = {
  client: SupabaseClient; tripId: string; userId: string; onCancel: () => void;
} & ({ kind: 'activity'; existing?: ActivitySuggestion; onSave: (value: NewActivity) => Promise<void> }
   | { kind: 'stay'; existing?: TripAccommodation; onSave: (value: NewAccommodation) => Promise<void> });

type Draft = {
  name: string; source: string; location: string; price: string; currency: string; priceBasis: PriceBasis;
  bedrooms: string; bathrooms: string; guests: string; checkIn: string; checkOut: string;
  duration: string; date: string; notes: string;
};
function defaultDraft(props: Props): Draft {
  const empty: Draft = { name:'',source:'',location:'',price:'',currency:'USD',priceBasis:'unspecified',bedrooms:'',bathrooms:'',guests:'',checkIn:'',checkOut:'',duration:'',date:'',notes:'' };
  if (props.kind === 'activity' && props.existing) {
    const a=props.existing;
    return {...empty,name:a.title,source:a.source_url??'',location:a.location??'',price:a.price_amount?.toString()??'',currency:a.price_currency??'USD',priceBasis:a.price_basis??'unspecified',duration:a.duration??'',date:a.scheduled_date??'',notes:a.notes};
  }
  if (props.kind === 'stay' && props.existing) {
    const a=props.existing;
    return {...empty,name:a.name,source:a.listing_url??'',location:a.address??'',price:a.total_price?.toString()??'',currency:a.price_currency??'USD',bedrooms:a.bedrooms?.toString()??'',bathrooms:a.bathrooms?.toString()??'',guests:a.guest_capacity?.toString()??'',checkIn:a.check_in??'',checkOut:a.check_out??'',notes:a.notes};
  }
  return empty;
}
const numeric = (s: string) => s.trim() === '' ? undefined : Number(s);

export default function TravelDetailsForm(props: Props) {
  const stay=props.kind==='stay';
  const [draft,setDraft]=useState<Draft>(()=>defaultDraft(props));
  const [confirmation,setConfirmation]=useState('');
  const [photo,setPhoto]=useState<File|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const identified=draft.source.trim()?classifyTravelUrl(draft.source.trim()):null;
  const change=(key:keyof Draft,value:string)=>setDraft(previous=>({...previous,[key]:value}));
  const field=(key:keyof Draft,label:string,type='text',placeholder='',extra:React.InputHTMLAttributes<HTMLInputElement>={})=><label className="travel-field">{label}<input {...extra} type={type} value={draft[key]} placeholder={placeholder} onChange={e=>change(key,e.target.value)}/></label>;

  async function importDetails(){
    setNotice(''); setBusy(true);
    try {
      if(identified?.kind==='invalid') throw new Error('Use a valid HTTPS link, or leave the link blank.');
      if(stay && identified?.kind==='public') throw new Error('For a stay, use an Airbnb listing or reservation link.');
      let parsed=parseTravelDetails(confirmation);
      if(!stay && identified?.kind==='public' && identified.url){
        const publicData=await importPublicActivity(identified.url);
        if(publicData) parsed={...publicData,...parsed};
      }
      const pricing=importedPricing(confirmation,parsed,props.kind);
      const capacity=stay?importedStayCapacity(confirmation):undefined;
      const filled=Object.keys(parsed).length;
      setDraft(previous=>({...previous,
        name:parsed.name??previous.name,location:parsed.location??previous.location,
        ...(pricing??{}),
        bedrooms:parsed.bedrooms?.toString()??previous.bedrooms,bathrooms:parsed.bathrooms?.toString()??previous.bathrooms,guests:capacity?.toString()??previous.guests,
        checkIn:parsed.checkIn??previous.checkIn,checkOut:parsed.checkOut??previous.checkOut,
        duration:parsed.duration??previous.duration,notes:parsed.description??previous.notes,
        source:identified?.url??previous.source,
      }));
      setNotice(filled ? ((parsed.price!==undefined || parsed.currency) && !pricing ? 'Details found, but amount, currency or price basis was unclear. Price and currency were left unchanged; review both before saving.' : 'Details found. Review and edit them below before saving.') : identified?.kind==='airbnb-reservation' ? 'Reservation recognized. Paste the confirmation text to prefill the details; private booking links are never shared.' : 'No details were available automatically. Paste the listing or activity details, or fill them in below.');
    } catch(e){setNotice(e instanceof Error?e.message:'Could not import details.');}
    finally{setBusy(false);}
  }

  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault(); setNotice(''); setBusy(true);
    let uploaded:string|undefined;
    try {
      if(!draft.name.trim()) throw new Error('Enter a name before saving.');
      if(identified?.kind==='invalid') throw new Error('Use a valid HTTPS link or remove it.');
      if(stay && identified?.kind==='public') throw new Error('Enter an Airbnb listing or reservation link.');
      if(!stay && identified?.kind==='airbnb-reservation') throw new Error('Private reservation links cannot be shared as activities.');
      if(draft.price.trim() && (!Number.isFinite(Number(draft.price)) || Number(draft.price)<0)) throw new Error('Enter a valid nonnegative price.');
      if(!/^[A-Z]{3}$/.test(draft.currency)) throw new Error('Enter a three-letter currency code.');
      if(stay && draft.checkIn && draft.checkOut && draft.checkIn>draft.checkOut) throw new Error('Check-out must be after check-in.');
      uploaded=photo?await uploadTripPhoto(props.client,props.tripId,props.userId,photo):undefined;
      const imagePath=uploaded??props.existing?.image_path??null;
      if(props.kind==='stay') await props.onSave({
        name:draft.name,listingUrl:identified?.kind==='airbnb-listing'?identified.url:undefined,
        address:draft.location,checkIn:draft.checkIn,checkOut:draft.checkOut,guestCapacity:numeric(draft.guests),
        bedrooms:numeric(draft.bedrooms),bathrooms:numeric(draft.bathrooms),totalPrice:numeric(draft.price),currency:draft.currency,imagePath,notes:draft.notes,
      });
      else await props.onSave({ title:draft.name,sourceUrl:identified?.url,location:draft.location,price:numeric(draft.price),currency:draft.currency,priceBasis:draft.priceBasis,duration:draft.duration,scheduledDate:draft.date,imagePath,notes:draft.notes });
    } catch(e) {
      if(uploaded) try{await removeTripPhoto(props.client,uploaded);}catch{/* cleanup is best effort */}
      setNotice(e instanceof Error?e.message:'Could not save. Please try again.');
    } finally{setBusy(false);}
  }

  return <section className="travel-editor" aria-label={stay?'Accommodation details':'Activity details'}>
    <header className="travel-editor-heading"><div><span className="roam-eyebrow">MAKE IT YOURS</span><h2>{props.existing?'Edit':stay?'Suggest':'Add'} {stay?'a stay':'an activity'}</h2></div><button type="button" className="travel-secondary" disabled={busy} onClick={props.onCancel}>Cancel</button></header>
    <form onSubmit={save} className="travel-form">
      <div className="travel-import-box">
        <span className="travel-import-title"><Link2 size={18}/> Import details</span>
        {field('source',stay?'Airbnb listing or reservation URL (optional)':'Public experience or excursion URL (optional)','url',stay?'https://www.airbnb.com/rooms/…':'https://…',{maxLength:2048})}
        {identified?.kind==='airbnb-reservation'&&<p className="travel-hint">Private reservation recognized. Paste the confirmation below. The private link itself will not be saved or shared.</p>}
        <details open={identified?.kind==='airbnb-reservation'||undefined}>
          <summary><FileText size={16}/> Paste booking or listing details</summary>
          <p className="travel-hint">Copy the details from the confirmation or activity page, excluding booking codes, contact details and passwords. Only recognized fields are imported locally.</p>
          <textarea rows={5} value={confirmation} maxLength={18000} onChange={e=>setConfirmation(e.target.value)} placeholder={stay?'Property name: Casa Cartagena\nLocation: Cartagena, Colombia\nTotal: USD 2400\nBedrooms: 4\nGuest capacity: 8\nCheck-in: 2027-06-12':'Activity: Rosario Islands tour\nPrice: USD 95\nDuration: 6 hours\nLocation: Cartagena'}/>
          <label className="travel-upload-text">Or choose a plain-text confirmation (.txt)<input type="file" accept=".txt,text/plain" onChange={async e=>{const f=e.target.files?.[0]; if(!f)return;if(f.size>50000){setNotice('Choose a text file under 50 KB.');return;}try{setConfirmation((await f.text()).slice(0,18000));}catch{setNotice('Could not read the text file.');}}}/></label>
        </details>
        <button className="travel-secondary" type="button" disabled={busy} onClick={()=>void importDetails()}><Sparkles size={16}/> {busy?'Working…':'Import details'}</button>
        <div className="travel-hint">No AI. Unsupported sites use pasted details; nothing is invented.</div>
      </div>
      {field('name',stay?'Property name':'Activity name','text',stay?'Cartagena villa':'Rosario Islands boat tour',{required:true,maxLength:200})}
      {field('location','Location (shared with the crew)','text','Cartagena, Colombia',{maxLength:300})}
      <div className="travel-fields-two">
        {field('price',stay?'Total stay price':'Estimated excursion price','number','Not provided',{min:0,max:9999999999,step:0.01})}
        <label className="travel-field">Currency<input value={draft.currency} maxLength={3} pattern="[A-Z]{3}" onChange={e=>change('currency',e.target.value.toUpperCase())} placeholder="USD" required/></label>
      </div>
      {!stay&&<label className="travel-field">Price basis<select value={draft.priceBasis} onChange={e=>change('priceBasis',e.target.value)}><option value="unspecified">Not specified</option><option value="per_person">Per person</option><option value="total">Total for the group</option></select></label>}
      {stay?<><div className="travel-fields-two">{field('bedrooms','Bedrooms','number','Not provided',{min:0,max:100,step:1})}{field('bathrooms','Bathrooms','number','Not provided',{min:0,max:100,step:0.5})}</div>
        {field('guests','Guest capacity (maximum)','number','Not provided',{min:1,max:100,step:1})}
        <div className="travel-fields-two">{field('checkIn','Check-in','date')}{field('checkOut','Check-out','date')}</div></>:<div className="travel-fields-two">{field('duration','Duration','text','e.g. 6 hours',{maxLength:120})}{field('date','Suggested date','date')}</div>}
      <label className="travel-field">{stay?'What should the crew know?':'Description and notes'}<textarea rows={3} maxLength={2000} placeholder="Add useful details for the group…" value={draft.notes} onChange={e=>change('notes',e.target.value)}/></label>
      <label className="travel-file"><ImagePlus size={25}/><span><strong>{photo?photo.name:props.existing?.image_path?'Replace photo (optional)':'Add a photo'}</strong><small>Upload a JPG, PNG or WebP you have permission to share. Only trip members can view it.</small></span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setPhoto(e.target.files?.[0]??null)}/></label>
      {notice&&<p className="notice" role="status">{notice}</p>}
      <button className="primary" disabled={busy}>{busy?'Working…':props.existing?'Save changes':stay?'Suggest accommodation':'Submit suggestion'}</button>
    </form>
  </section>;
}
