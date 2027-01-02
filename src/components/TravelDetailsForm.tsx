'use client';
import ActivityScheduleFields from '@/components/ActivityScheduleFields';
import { normalizeActivitySchedule } from '@/lib/activity-schedule';
import { FormEvent, useState, type InputHTMLAttributes } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FileText, ImagePlus, Link2, Sparkles, ExternalLink, ClipboardPaste } from 'lucide-react';
import { safeRestaurantMenuUrl, classifyTravelUrl, classifyAccommodationUrl, safeAccommodationListingUrl, hasHotelConfirmationEvidence, parseTravelDetails, importedPricing, importedStayCapacityDetails } from '@/lib/travel-import';
import { activityCatalogNeedsSelection,normalizedActivityOcrLabels,cleanActivityDuration } from '@/lib/activity-catalog-guard';
import { importPublicActivity, wikipediaActivityRequest } from '@/lib/public-activity-import';
import { publicPageProvider } from '@/lib/public-page-provider';
import { importWikipediaPhoto, safePhotoAttribution, type PhotoAttribution } from '@/lib/wikimedia-photo';
import { recognizeBookingScreenshots, recognizeBookingScreenshotPages } from '@/lib/booking-ocr';
import { readBookingPdf } from '@/lib/pdf-confirmation';
import PdfPhotoPicker from '@/components/PdfPhotoPicker';
import BookingImportDropzone from '@/components/BookingImportDropzone';
import { filesFromBookingTransfer, includesBookingClipboardImage, validateBookingImportFiles } from '@/lib/booking-import-files';
import { uploadTripPhoto, removeTripPhoto } from '@/lib/trip-photos';
import type { ActivitySuggestion, NewActivity, PriceBasis, PriceQualifier } from '@/types/trips';
import type { AccommodationType, NewAccommodation, TripAccommodation } from '@/types/accommodations';

type Props = {
  client: SupabaseClient; tripId: string; userId: string; onCancel: () => void;
  tripStartDate?: string | null; tripEndDate?: string | null; tripTitle?: string;
  cityStops?: {id:string;city:string;start_date:string|null;end_date:string|null}[];
} & ({ kind: 'activity'; existing?: ActivitySuggestion; onSave: (value: NewActivity) => Promise<void> }
   | { kind: 'stay'; existing?: TripAccommodation; onSave: (value: NewAccommodation) => Promise<void> });

type Draft = {
  name: string; accommodationType: AccommodationType; roomCount: string; city: string; source: string; listingUrl: string; menuUrl: string; location: string; price: string; currency: string; priceBasis: PriceBasis; priceQualifier: PriceQualifier;
  bedrooms: string; beds: string; bathrooms: string; guests: string; capacityAtLeast: string; bookedGuests: string; checkIn: string; checkOut: string; checkInTime: string; checkOutTime: string;
  duration: string; date: string; startTime:string; endTime:string; notes: string;
};
function defaultDraft(props: Props): Draft {
  const empty: Draft = { name:'',accommodationType:'airbnb',roomCount:'',city:'',source:'',listingUrl:'',menuUrl:'',location:'',price:'',currency:'USD',priceBasis:'unspecified',priceQualifier:'estimate',bedrooms:'',beds:'',bathrooms:'',guests:'',capacityAtLeast:'no',bookedGuests:'',checkIn:'',checkOut:'',checkInTime:'',checkOutTime:'',duration:'',date:'',startTime:'',endTime:'',notes:'' };
  if (props.kind === 'activity' && props.existing) {
    const a=props.existing;
    return {...empty,name:a.title,source:a.source_url??'',menuUrl:a.menu_url??'',city:a.city??'',startTime:a.scheduled_start_time?.slice(0,5)??'',endTime:a.scheduled_end_time?.slice(0,5)??'',location:a.location??'',price:a.price_amount?.toString()??'',currency:a.price_currency??'USD',priceBasis:a.price_basis??'unspecified',priceQualifier:a.price_qualifier??'estimate',duration:a.duration??'',date:a.scheduled_date??'',notes:a.notes};
  }
  if (props.kind === 'stay' && props.existing) {
    const a=props.existing;
    return {...empty,name:a.name,accommodationType:a.accommodation_type??'airbnb',roomCount:a.room_count?.toString()??'',city:a.city??'',source:a.listing_url??'',listingUrl:a.listing_url??'',location:a.address??'',price:a.total_price?.toString()??'',currency:a.price_currency??'USD',bedrooms:a.bedrooms?.toString()??'',beds:a.beds?.toString()??'',bathrooms:a.bathrooms?.toString()??'',guests:a.guest_capacity?.toString()??'',capacityAtLeast:a.guest_capacity_at_least?'yes':'no',bookedGuests:a.booked_guests?.toString()??'',checkIn:a.check_in??'',checkOut:a.check_out??'',checkInTime:a.check_in_time?.slice(0,5)??'',checkOutTime:a.check_out_time?.slice(0,5)??'',notes:a.notes};
  }
  return empty;
}
const numeric = (s: string) => s.trim() === '' ? undefined : Number(s);
const isTripCom = (raw: string) => /^https:\/\/us\.trip\.com\/things-to-do\/detail\/\d{1,20}\/?$/i.test(raw);
type ProviderDetails = { name?: string; description?: string; price?: number; currency?: string; priceBasis?: PriceBasis; priceQualifier?: PriceQualifier; location?: string; duration?: string };

export default function TravelDetailsForm(props: Props) {
  const stay=props.kind==='stay';
  const [draft,setDraft]=useState<Draft>(()=>defaultDraft(props));
  const [confirmation,setConfirmation]=useState('');
  const [confirmationOrigin,setConfirmationOrigin]=useState('copied text');
  const [localPdfText,setLocalPdfText]=useState('');
  const [photo,setPhoto]=useState<File|null>(null);
  const [pdfPhotos,setPdfPhotos]=useState<File[]>([]);
  const [photoAttribution,setPhotoAttribution]=useState<PhotoAttribution|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [progress,setProgress]=useState('');
  const [review,setReview]=useState<string[]>([]);
  const inferredYear=props.tripStartDate?.slice(0,4)??props.tripTitle?.match(/\b20\d{2}\b/)?.[0]??'';
  const [importYear,setImportYear]=useState(inferredYear);
  const identified=draft.source.trim()?(stay?classifyAccommodationUrl(draft.source.trim()):classifyTravelUrl(draft.source.trim())):null;
  const change=(key:keyof Draft,value:string)=>{if(key==='source'&&photoAttribution){setPhoto(null);setPhotoAttribution(null);}setDraft(previous=>({...previous,[key]:value,...(key==='date'&&!value?{startTime:'',endTime:''}:{})}));};
  const field=(key:keyof Draft,label:string,type='text',placeholder='',extra:InputHTMLAttributes<HTMLInputElement>={})=><label className="travel-field">{label}<input {...extra} type={type} value={draft[key]} placeholder={placeholder} onChange={e=>change(key,e.target.value)}/></label>;
  const originalLink=identified?.kind==='airbnb-reservation'||identified?.kind==='private-reservation'?undefined:identified?.url;
  const inputStayType=(input:string,listing?:string):AccommodationType=>{
    const captured=listing?classifyAccommodationUrl(listing,false):null;
    const sourceAirbnb=classifyTravelUrl(draft.source).kind==='airbnb-listing'||classifyTravelUrl(draft.source).kind==='airbnb-reservation';
    if(captured?.kind==='airbnb-listing')return 'airbnb';
    if(captured?.kind==='hotel-listing'||identified?.kind==='hotel-listing')return 'hotel';
    if(!sourceAirbnb&&hasHotelConfirmationEvidence(input))return 'hotel';
    return draft.accommodationType;
  };

  async function applyImport(input:string, fetchLink:boolean, inputOrigin='copied text', forcedStayType?:AccommodationType) {
    if(!stay&&input.trim()){input=normalizedActivityOcrLabels(input);if(activityCatalogNeedsSelection(input).needsSelection){setNotice('This source appears to list multiple excursions or a price table. Import one activity page or paste the details for only one experience. Your current draft is unchanged.');return;}}
    const liveLink=identified?.url;
    let provider:ProviderDetails|null=null;
    let providerFailure='';
    if(fetchLink&&!input.trim()&&identified?.kind==='invalid'&&!stay) throw new Error('Use a valid HTTPS link, or leave the link blank. You can still import a saved confirmation.');
    if(fetchLink && !stay && identified?.kind==='public' && liveLink) {
      if(isTripCom(liveLink)) {
        try {
          const response=await fetch('/api/import/tripcom',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:liveLink.replace(/\/$/,'')})});
          const data=await response.json();
          if(response.ok && data.details && typeof data.details.name==='string') provider=data.details;
          else providerFailure=typeof data.error==='string'?data.error:'Trip.com could not provide details just now.';
        } catch {providerFailure='The public activity provider could not be reached.';}
      } else if(publicPageProvider(liveLink)) {
        try {
          const response=await fetch('/api/import/public-page',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:liveLink})});
          const data=await response.json();
          if(response.ok&&data.details&&typeof data.details.name==='string')provider=data.details;
          else providerFailure=typeof data.error==='string'?data.error:'The source could not provide matching public activity details.';
        }catch{providerFailure='The public activity source could not be reached.';}
      } else {
        provider=await importPublicActivity(liveLink);
      }
    }
    const context={
      kind:props.kind,accommodationType:stay?(forcedStayType??inputStayType(input)):undefined,tripStartDate:props.tripStartDate,tripEndDate:props.tripEndDate,
      year:/^20\d{2}$/.test(importYear)?Number(importYear):undefined,
      expectedCurrency:draft.currency,
    };
    const parsed=parseTravelDetails(input,context);
    let importedPhoto=false;
    if(provider&&liveLink&&!photo&&!props.existing?.image_path&&(!parsed.name||parsed.name.toLowerCase()===provider.name?.toLowerCase())){
      setProgress('Checking for an authorized photo…');
      const licensed=await importWikipediaPhoto(wikipediaActivityRequest(liveLink));
      if(licensed){setPhoto(licensed.file);setPhotoAttribution(licensed.attribution);importedPhoto=true;}
    }
    const localPrice=importedPricing(input,parsed,props.kind);
    const capacity=stay?importedStayCapacityDetails(input,context.accommodationType):undefined;
    const roomOnly=stay&&context.accommodationType!=='hotel'&&Boolean(capacity||parsed.bedrooms!=null||parsed.beds!=null||parsed.bathrooms!=null)&&!parsed.checkIn&&!parsed.checkOut&&!parsed.bookedGuests&&!localPrice;
    const retainLocation=roomOnly&&Boolean(parsed.location)&&/\d/.test(draft.location)&&!(/\d/.test(parsed.location??''));
    const retainName=roomOnly&&Boolean(draft.name.trim())&&/^(?:(?:entire|private|shared)\s+)?(?:villa|home|house|apartment|condo|cabin|room|hotel|rental unit)\s+in\s+/i.test(parsed.name??'');
    const providerPrice=provider?.price!==undefined&&provider.currency?{price:provider.price.toString(),currency:provider.currency,priceBasis:provider.priceBasis??'unspecified',priceQualifier:provider.priceQualifier??'estimate'}:null;
    // Text supplied by the traveler wins. An ambiguous local amount may not be paired with a provider currency.
    const pricing=localPrice?{...localPrice,priceQualifier:(parsed.priceIsFrom?'from':'estimate') as PriceQualifier}:parsed.price===undefined&&parsed.currency===undefined?providerPrice:null;
    const updates:Partial<Draft>={};
    const sources:Partial<Record<keyof Draft,string>>={};
    const put=(key:keyof Draft,value:string|number|undefined|null,origin=inputOrigin)=>{if(value!==undefined&&value!==null&&value!==''){(updates as Record<string,string>)[key]=String(value);sources[key]=origin;}};
    if(!retainName)put('name',parsed.name??provider?.name,parsed.name?inputOrigin:'public link');if(!retainLocation)put('location',parsed.location??provider?.location,parsed.location?inputOrigin:'public link');
    if(pricing){const keys=stay?(['price','currency'] as const):(['price','currency','priceBasis','priceQualifier'] as const);for(const key of keys){put(key,pricing[key],localPrice?inputOrigin:'public link');}}
    if(stay){if(context.accommodationType&&context.accommodationType!==draft.accommodationType)put('accommodationType',context.accommodationType);put('roomCount',parsed.roomCount);put('city',parsed.city);if(context.accommodationType!=='hotel'){put('bedrooms',parsed.bedrooms);put('bathrooms',parsed.bathrooms);}put('beds',parsed.beds);if(capacity){put('guests',capacity.value);put('capacityAtLeast',capacity.atLeast?'yes':'no');}put('bookedGuests',parsed.bookedGuests);put('checkIn',parsed.checkIn);put('checkOut',parsed.checkOut);put('checkInTime',parsed.checkInTime);put('checkOutTime',parsed.checkOutTime);}
    else{const cleanDuration=cleanActivityDuration(parsed.duration);put('duration',cleanDuration??provider?.duration,cleanDuration?inputOrigin:'public link');}
    put('notes',parsed.description??provider?.description,parsed.description?inputOrigin:'public link');
    if(stay&&liveLink&&safeAccommodationListingUrl(liveLink,context.accommodationType??draft.accommodationType)) updates.listingUrl=liveLink;
    if(liveLink&&!stay) updates.source=liveLink;
    const names:Partial<Record<keyof Draft,string>>={name:stay?'property name':'activity name',accommodationType:'accommodation type',roomCount:'rooms booked',city:'city',location:'location',price:'price',currency:'currency',priceBasis:'price basis',priceQualifier:'price type',bedrooms:'bedrooms',beds:'beds',bathrooms:'bathrooms',guests:capacity?.atLeast?'listed capacity (at least)':'maximum capacity',capacityAtLeast:'capacity type',bookedGuests:'booked guest count',checkIn:'check-in date',checkOut:'checkout date',checkInTime:'check-in time',checkOutTime:'checkout time',duration:'duration',notes:'notes'};
    const importedKeys=(Object.keys(updates) as (keyof Draft)[]).filter(key=>key!=='source'&&key!=='listingUrl');
    const filled=importedKeys.map(key=>names[key]??key);
    setDraft(previous=>({...previous,...updates}));
    setReview([...importedKeys.map(key=>(names[key]??key)+' ('+(sources[key]??inputOrigin)+')'),...(importedPhoto?['Photo (licensed Wikimedia Commons image)']:[])]);
    const linkCaution=identified?.kind==='invalid'?(stay?' This unsupported source link will not be saved.':' Remove or correct the unsupported link before saving.'):'';
    const caution=parsed.currencyNeedsReview?' The currency for the dollar amount follows your selected currency. Please verify it.':'';
    if(filled.length){
      const unclear=!pricing&&(parsed.price!==undefined||parsed.currency!==undefined);
      setNotice('Prefilled '+filled.length+' field'+(filled.length===1?'':'s')+'. Review below before saving.'+caution+(unclear?' Price and currency were left unchanged because the source was ambiguous.':'')+linkCaution+(retainLocation&&parsed.location?' Existing reservation location retained.':'')+(capacity?.atLeast?' The listing says '+capacity.value+'+ guests, not an exact maximum.':'')+(importedPhoto?' A licensed photo is ready to save.':'')+(providerFailure?' '+providerFailure:''));
    }else if(!fetchLink&&input.trim()){
      setNotice('No supported detail fields were recognized in this '+(inputOrigin.startsWith('PDF')?'PDF':'image text')+'. You can still choose a detected photo and enter the details manually.');
    }else if(identified?.kind==='airbnb-reservation'||identified?.kind==='private-reservation'){
      setNotice('Private booking link recognized. Import a PDF, pasted booking text or screenshots to read the actual reservation information. The private link will not be saved.');
    }else if(stay&&(identified?.kind==='airbnb-listing'||identified?.kind==='hotel-listing'||identified?.kind==='website')){
      setNotice('Public property link recognized. Import a saved confirmation PDF, pasted text or screenshots to prefill your stay details; Roam does not scrape booking sites.');
    }else{
      setNotice(providerFailure||'This provider does not offer a supported direct import. Import a PDF, paste visible page text or use screenshots to fill the fields.');
    }
  }

  async function importDetails(){
    setNotice('');setBusy(true);setProgress('Importing details…');
    try{await applyImport(confirmation||localPdfText,confirmationOrigin!=='screenshot text'&&(!localPdfText||Boolean(confirmation)),localPdfText&&!confirmation?'PDF confirmation':confirmationOrigin);}
    catch(e){setNotice(e instanceof Error?e.message:'Could not import details.');}
    finally{setBusy(false);setProgress('');}
  }
  async function readScreenshots(files:File[]){
    if(!files.length)return;
    setBusy(true);setNotice('');setProgress('Preparing text recognition…');
    try {
      const raw=await recognizeBookingScreenshots(files,setProgress);
      if(!raw.trim())throw new Error('No text found. Try a clearer screenshot or paste copied text.');
      // A new batch must replace stale OCR source text; already-reviewed fields stay in the draft, and recognized facts from the new source take precedence.
      const latest=raw.slice(0,28000);
      setConfirmation(latest);setConfirmationOrigin('screenshot text');
      await applyImport(latest,false,'screenshot text');
    }catch(e){setNotice(e instanceof Error?e.message:'Could not read the screenshots. Paste text instead.');}
    finally{setBusy(false);setProgress('');}
  }

  async function importPdf(file:File){
    setBusy(true);setNotice('');setProgress('Preparing PDF import…');
    try {
      const previousPdfCover=Boolean(photo&&pdfPhotos.includes(photo));
      const result=await readBookingPdf(file,setProgress,recognizeBookingScreenshotPages,raw=>{const classification=classifyTravelUrl(raw);if(stay){const property=classifyAccommodationUrl(raw,false);return property.kind==='airbnb-listing'||property.kind==='hotel-listing'?property.url:undefined;}const candidate=classification.kind==='public'?classification.url:undefined;return candidate&&/^https:\/\/(?:us|www)\.trip\.com\/things-to-do\/detail\/\d{1,20}\/?$/i.test(candidate)?candidate:undefined;});
      if(!stay&&activityCatalogNeedsSelection(normalizedActivityOcrLabels(result.text)).needsSelection){setNotice('This PDF appears to contain multiple excursions or a price table. Save just one activity page as a PDF, or paste the details for one experience. No catalog photo or detail was automatically selected.');return;}
      if(previousPdfCover)setPhoto(null);
      setPdfPhotos([]);setLocalPdfText('');
      const candidates=result.photos.map(candidate=>candidate.file);setPdfPhotos(candidates);
      const detectedStayType=stay?inputStayType(result.text,result.listingUrl):undefined;
      const autoPhoto=Boolean(candidates.length&&(!photo||previousPdfCover)&&!props.existing?.image_path&&(!stay||detectedStayType==='airbnb'));
      if(autoPhoto){setPhoto(candidates[0]);setPhotoAttribution(null);}
      setConfirmation('');setConfirmationOrigin('copied text');setLocalPdfText(result.text);
      await applyImport(result.text,false,result.ocrPages?'PDF confirmation (text / scanned pages)':'PDF confirmation',detectedStayType);
      const listing=result.listingUrl;
      if(stay&&listing&&detectedStayType&&safeAccommodationListingUrl(listing,detectedStayType)&&!safeAccommodationListingUrl(draft.listingUrl,detectedStayType)&&!safeAccommodationListingUrl(identified?.url,detectedStayType)){
        setDraft(previous=>({...previous,listingUrl:listing,source:previous.source.trim()?previous.source:listing}));
        setReview(previous=>[...previous,'shareable listing URL (PDF)']);
      }
      if(!stay&&listing&&!draft.source.trim()){setDraft(previous=>({...previous,source:listing}));setReview(previous=>[...previous,'public activity URL (PDF)']);}
      if(result.photos.length)setNotice(previous=>previous+' '+result.photos.length+' photo'+(result.photos.length===1?'':'s')+' found in your PDF. '+(autoPhoto?'The first suitable photo is selected; you can replace it below.':'Choose only an authorized property cover photo below; do not select identity or payment documents.'));
    }catch(e){setNotice(e instanceof Error?e.message:'Could not read the PDF. Try screenshots or copied text.');}
    finally{setBusy(false);setProgress('');}
  }

  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setNotice('');setBusy(true);setProgress('Saving…');
    let uploaded:string|undefined;
    try {
      if(!draft.name.trim())throw new Error('Enter a name before saving.');
      if(!stay&&identified?.kind==='invalid')throw new Error('Use a valid HTTPS link or remove it.');
      if(!stay&&draft.menuUrl.trim()&&!safeRestaurantMenuUrl(draft.menuUrl))throw new Error('Use a public HTTPS menu page or menu PDF, or leave it blank.');
      if(!stay && identified?.kind==='airbnb-reservation')throw new Error('Private reservation links cannot be shared as activities.');
      const explicitListing=stay&&draft.listingUrl.trim()?safeAccommodationListingUrl(draft.listingUrl,draft.accommodationType):null;
      if(stay&&draft.listingUrl.trim()&&!explicitListing)throw new Error('Use a public property listing or hotel homepage matching the selected accommodation type, or clear the shareable link. Never share private booking links.');
      const listing=stay?(safeAccommodationListingUrl(identified?.url,draft.accommodationType)??explicitListing):null;
      if(draft.price.trim() && (!Number.isFinite(Number(draft.price))||Number(draft.price)<0))throw new Error('Enter a valid nonnegative price.');
      if(!/^[A-Z]{3}$/.test(draft.currency))throw new Error('Enter a three-letter currency code.');
      if(stay&&draft.checkIn&&draft.checkOut&&draft.checkIn>draft.checkOut)throw new Error('Check-out must be after check-in.');
      if(!stay)normalizeActivitySchedule(draft.city,draft.date,draft.startTime,draft.endTime);
      uploaded=photo?await uploadTripPhoto(props.client,props.tripId,props.userId,photo):undefined;
      const imagePath=uploaded??props.existing?.image_path??null;
      if(props.kind==='stay') await props.onSave({
        name:draft.name,accommodationType:draft.accommodationType,roomCount:draft.accommodationType==='airbnb'?undefined:numeric(draft.roomCount),city:draft.city,listingUrl:listing||undefined,address:draft.location,checkIn:draft.checkIn,checkOut:draft.checkOut,checkInTime:draft.checkInTime,checkOutTime:draft.checkOutTime,
        guestCapacity:draft.accommodationType==='hotel'?undefined:numeric(draft.guests),guestCapacityAtLeast:draft.accommodationType!=='hotel'&&draft.capacityAtLeast==='yes'&&Boolean(draft.guests.trim()),bookedGuests:numeric(draft.bookedGuests),bedrooms:draft.accommodationType==='hotel'?undefined:numeric(draft.bedrooms),beds:numeric(draft.beds),bathrooms:draft.accommodationType==='hotel'?undefined:numeric(draft.bathrooms),
        totalPrice:numeric(draft.price),currency:draft.currency,imagePath,notes:draft.notes,
      });
      else await props.onSave({ title:draft.name,sourceUrl:identified?.url,menuUrl:safeRestaurantMenuUrl(draft.menuUrl),location:draft.location,price:numeric(draft.price),currency:draft.currency,priceBasis:draft.priceBasis,priceQualifier:draft.priceQualifier,duration:draft.duration,scheduledDate:draft.date,city:draft.city,scheduledStartTime:draft.startTime,scheduledEndTime:draft.endTime,imagePath,photoAttribution:photo?photoAttribution:(props.existing?.photo_attribution??null),notes:draft.notes });
    }catch(e){
      if(uploaded)try{await removeTripPhoto(props.client,uploaded);}catch{/* cleanup best effort */}
      setNotice(e instanceof Error?e.message:'Could not save. Please try again.');
    }finally{setBusy(false);setProgress('');}
  }

  return <section className="travel-editor" aria-label={stay?'Accommodation details':'Activity details'}>
    <header className="travel-editor-heading"><div><span className="roam-eyebrow">MAKE IT YOURS</span><h2>{props.existing?'Edit':stay?'Suggest':'Add'} {stay?'a stay':'an activity'}</h2></div><button type="button" className="travel-secondary" disabled={busy} onClick={props.onCancel}>Cancel</button></header>
    <form onSubmit={save} className="travel-form">
      <div className="travel-import-box">
        <span className="travel-import-title"><Link2 size={18}/> Import details</span>
        {stay&&<label className="travel-field">Accommodation type<select value={draft.accommodationType} onChange={e=>change('accommodationType',e.target.value)}><option value="airbnb">Airbnb / vacation rental</option><option value="hotel">Hotel</option><option value="other">Other accommodation</option></select></label>}
        {field('source',stay?'Property listing, hotel website or booking URL (optional)':'Public experience or excursion URL (optional)','url','Paste a link…',{maxLength:2048})}
        {originalLink&&<a className="travel-source" href={originalLink} target="_blank" rel="noopener noreferrer">Open original page <ExternalLink size={14}/></a>}
        {(identified?.kind==='airbnb-reservation'||identified?.kind==='private-reservation')&&<><a className="travel-source" href={draft.source.trim()} target="_blank" rel="noopener noreferrer">Open your private reservation <ExternalLink size={14}/></a><p className="travel-hint"><strong>Private booking detected.</strong> Roam cannot read signed-in reservation pages from URLs. Import a saved PDF, screenshots or copied details below. The private URL is never saved or shared with your crew.</p></>}
        {stay&&(identified?.kind==='airbnb-listing'||identified?.kind==='hotel-listing'||identified?.kind==='website')&&<p className="travel-hint">Public property link detected. Import a saved PDF, copied page details or screenshots to prefill; Roam does not scrape booking websites.</p>}
        {stay&&identified?.kind==='invalid'&&<p className="travel-hint">This unsupported URL will not be saved. A local confirmation PDF can still be imported.</p>}
        {identified?.kind==='public'&&!stay&&isTripCom(identified.url??'')&&<p className="travel-hint">Trip.com activity detected. Select Import details to request available public product facts.</p>}
        {identified?.kind==='public'&&!stay&&publicPageProvider(identified.url??'')&&<p className="travel-hint">Official public activity page detected. Select Import details to request available activity facts.</p>}
        <div className="travel-import-divider"><span>Import the page or booking confirmation</span></div>
        <BookingImportDropzone busy={busy} progress={progress} onPdf={importPdf} onScreenshots={readScreenshots}/>
        <label className="travel-field"><span><ClipboardPaste size={16}/> Paste copied page or confirmation text</span><textarea rows={6} value={confirmation} maxLength={28000} onChange={e=>{setConfirmation(e.target.value);setConfirmationOrigin('copied text');}} onPaste={e=>{const files=filesFromBookingTransfer(e.clipboardData);if(!includesBookingClipboardImage(files))return;e.preventDefault();if(busy){setNotice('Wait until the current import finishes.');return;}const batch=validateBookingImportFiles(files,{screenshotsOnly:true});if(batch.kind==='invalid'){setNotice(batch.error);return;}if(batch.kind==='screenshots')void readScreenshots(batch.files);}} placeholder="Paste your actual booking or activity text here. No sample values are entered."/></label>
        <label className="travel-upload-text"><FileText size={15}/> Or load a plain-text confirmation (.txt)<input type="file" accept=".txt,text/plain" disabled={busy} onChange={async e=>{const f=e.target.files?.[0];if(!f)return;if(f.size>80000){setNotice('Choose a text file under 80 KB.');return;}try{const s=await f.text();setConfirmation(s.slice(0,28000));setConfirmationOrigin('copied text');}catch{setNotice('Could not read the text file.');}}}/></label>
        {stay&&<label className="travel-field">Booking year (for dates shown without a year)<input type="number" min="2000" max="2099" value={importYear} onChange={e=>setImportYear(e.target.value)} placeholder="Enter year if not included"/></label>}
        <button className="travel-secondary travel-import-action" type="button" disabled={busy||(!draft.source.trim()&&!confirmation.trim()&&!localPdfText)} onClick={()=>void importDetails()}><Sparkles size={16}/> {busy?progress||'Working…':'Import details'}</button>
        {localPdfText&&!confirmation&&<p className="travel-hint">PDF text is retained only in this open form. If you change the booking year or currency, choose Import details again.</p>}
        {confirmationOrigin==='screenshot text'&&<p className="travel-hint">This is the most recent screenshot batch. Its recognized facts update the form without mixing older text into this import.</p>}
        <div className="travel-hint">Imported fields stay editable. Check the price, year and capacity against your source; unavailable details remain blank.</div>
      </div>
      <div className="travel-review-header"><span className="roam-eyebrow">VERIFY BEFORE SAVING</span><h3>Review details</h3>{review.length>0&&<p className="travel-hint">Prefilled: {review.join(', ')}.</p>}{notice&&<p className="notice" role="status">{notice}</p>}</div>
      {field('name',stay?(draft.accommodationType==='hotel'?'Hotel name':'Property name'):'Activity name','text','Enter name',{required:true,maxLength:200})}
      {stay&&(!safeAccommodationListingUrl(identified?.url,draft.accommodationType)||draft.listingUrl!==safeAccommodationListingUrl(identified?.url,draft.accommodationType))&&field('listingUrl','Shareable public property link (optional)','url','Public listing or hotel homepage',{maxLength:2048})}
      {stay&&<><label className="travel-field">City (optional)<input type="text" value={draft.city} maxLength={200} list="stay-city-stops" placeholder="Enter a city or select a stop" onChange={e=>change('city',e.target.value)}/></label><datalist id="stay-city-stops">{(props.cityStops??[]).map(stop=><option key={stop.id} value={stop.city}/>)}</datalist></>}
      {!stay&&<><div className="travel-menu-field">{field('menuUrl','Restaurant menu URL (optional)','url','https://restaurant.com/menu',{maxLength:2048})}<small className="travel-hint">Add a public menu page or PDF so everyone can view it before voting. Leave blank for other activities.</small></div></>}
      {field('location','Location (shared with the crew)','text','Enter location or address',{maxLength:300})}
      <div className="travel-fields-two">
        {field('price',stay?'Total stay price':'Excursion price','number','Not provided',{min:0,max:9999999999,step:0.01})}
        <label className="travel-field">Currency<input value={draft.currency} maxLength={3} pattern="[A-Z]{3}" onChange={e=>change('currency',e.target.value.toUpperCase())} placeholder="USD" required/></label>
      </div>
      {!stay&&<div className="travel-fields-two"><label className="travel-field">Price basis<select value={draft.priceBasis} onChange={e=>change('priceBasis',e.target.value)}><option value="unspecified">Not specified</option><option value="per_person">Per person</option><option value="total">Total for group</option></select></label><label className="travel-field">Price type<select value={draft.priceQualifier} onChange={e=>change('priceQualifier',e.target.value)}><option value="estimate">Estimate</option><option value="from">Starting from</option><option value="exact">Confirmed amount</option></select></label></div>}
      {stay?<>{draft.accommodationType==='hotel'?<div className="travel-fields-two">{field('roomCount','Rooms booked','number','Not provided',{min:1,max:200,step:1})}{field('beds','Beds (if stated)','number','Not provided',{min:0,max:200,step:1})}</div>:<>
        {draft.accommodationType==='other'&&field('roomCount','Rooms booked (if applicable)','number','Not provided',{min:1,max:200,step:1})}
        <div className="travel-fields-two">{field('bedrooms','Bedrooms','number','Not provided',{min:0,max:100,step:1})}{field('beds','Beds','number','Not provided',{min:0,max:200,step:1})}</div><div className="travel-fields-two">{field('bathrooms','Bathrooms','number','Not provided',{min:0,max:100,step:0.5})}{field('guests','Guest capacity','number','Not provided',{min:1,max:200,step:1})}</div>
        <label className="travel-field">Capacity type<select value={draft.capacityAtLeast} onChange={e=>change('capacityAtLeast',e.target.value)}><option value="no">Exact maximum</option><option value="yes">At least this many guests (e.g. 16+)</option></select>{draft.capacityAtLeast==='yes'&&draft.guests&&<small>Listing capacity: {draft.guests}+ guests (exact maximum not provided).</small>}</label></>}
        {field('bookedGuests','Guests on reservation','number','Not provided',{min:1,max:200,step:1})}
        <div className="travel-fields-two">{field('checkIn','Check-in date','date')}{field('checkInTime',draft.accommodationType==='hotel'?'Check-in opens (local)':'Check-in time (local)','time')}</div>
        <div className="travel-fields-two">{field('checkOut','Checkout date','date')}{field('checkOutTime',draft.accommodationType==='hotel'?'Checkout by (local)':'Checkout time (local)','time')}</div></>:<div className="travel-fields-two">{field('duration','Duration','text','Not provided',{maxLength:120})}{field('date','Suggested date','date')}</div>}
      {!stay&&<ActivityScheduleFields city={draft.city} start={draft.startTime} end={draft.endTime} date={draft.date} cityStops={props.cityStops} disabled={busy} onCity={value=>change('city',value)} onStart={value=>change('startTime',value)} onEnd={value=>change('endTime',value)}/>}
      <label className="travel-field">{stay?'What should the crew know?':'Description and notes'}<textarea rows={3} maxLength={2000} placeholder="Add useful details for the group…" value={draft.notes} onChange={e=>change('notes',e.target.value)}/></label>
      <PdfPhotoPicker photos={pdfPhotos} selected={photo} disabled={busy} onChoose={file=>{setPhoto(file);setPhotoAttribution(null);}}/>
      {photo&&pdfPhotos.includes(photo)&&<button type="button" className="travel-secondary" disabled={busy} onClick={()=>setPhoto(null)}>Remove selected PDF cover photo</button>}
      <label className="travel-file"><ImagePlus size={25}/><span><strong>{photo?photo.name:props.existing?.image_path?'Replace photo (optional)':'Add a photo'}</strong><small>Upload a JPG, PNG or WebP you have permission to share. Only trip members can view it.</small></span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{setPhoto(e.target.files?.[0]??null);setPhotoAttribution(null);}}/></label>
      {!stay&&photoAttribution&&<div className="travel-hint"><strong>Photo imported from Wikimedia Commons.</strong> {photoAttribution.title} by {photoAttribution.artist} · <a href={photoAttribution.source} target="_blank" rel="noreferrer">Source</a> · <a href={photoAttribution.licenseUrl} target="_blank" rel="noreferrer">{photoAttribution.license}</a><br/><button type="button" className="travel-secondary" disabled={busy} onClick={()=>{setPhoto(null);setPhotoAttribution(null);}}>Remove imported photo</button></div>}
      {!stay&&!photo&&props.existing?.photo_attribution&&safePhotoAttribution(props.existing.photo_attribution)&&<p className="travel-hint">Existing image attribution is retained unless you replace it.</p>}
      <button className="primary" disabled={busy}>{busy?progress||'Working…':props.existing?'Save changes':stay?'Suggest accommodation':'Submit suggestion'}</button>
    </form>
  </section>;
}
