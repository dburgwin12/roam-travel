'use client';

import { useEffect, useId, useRef, useState, type ChangeEvent, type ClipboardEvent, type DragEvent } from 'react';
import { Camera, CircleAlert, FileText, LoaderCircle, UploadCloud } from 'lucide-react';
import { BOOKING_IMPORT_ACCEPT, filesFromBookingTransfer, isBookingFileTransfer, validateBookingImportFiles } from '@/lib/booking-import-files';
import './booking-import-dropzone.css';

interface BookingImportDropzoneProps {
  busy: boolean;
  progress?: string;
  onPdf: (file: File) => void | Promise<void>;
  onScreenshots: (files: File[]) => void | Promise<void>;
}

/** Accessible local booking import. Drag a batch onto the zone, click/tap it
 * to open the native file picker, or paste a screenshot while it has focus.
 * Actual OCR/PDF import stays in TravelDetailsForm's existing callbacks. */
export default function BookingImportDropzone({busy,progress,onPdf,onScreenshots}:BookingImportDropzoneProps) {
  const descriptionId=useId();
  const noticeId=useId();
  const input=useRef<HTMLInputElement>(null);
  const zone=useRef<HTMLDivElement>(null);
  const dragDepth=useRef(0);
  const inFlight=useRef(false);
  const mounted=useRef(false);
  const [dragging,setDragging]=useState(false);
  const [working,setWorking]=useState(false);
  const [rejection,setRejection]=useState('');
  const locked=busy||working;

  function clearDrag(){
    dragDepth.current=0;
    setDragging(false);
  }

  useEffect(()=>{
    mounted.current=true;
    // An accidental file drop elsewhere in the visible editor must not
    // navigate the browser away from unsaved travel details. Leave ordinary
    // link/text drags and other native <input type="file"> controls alone.
    function guard(event:globalThis.DragEvent){
      if(!isBookingFileTransfer(event.dataTransfer))return;
      const inZone=event.target instanceof Node&&zone.current?.contains(event.target);
      const nativePicker=event.composedPath().some(node=>node instanceof HTMLInputElement&&node.type==='file'&&!zone.current?.contains(node));
      if(nativePicker)return;
      event.preventDefault();
      if(!inZone&&event.type==='dragover'&&event.dataTransfer)event.dataTransfer.dropEffect='none';
      if(!inZone&&event.type==='drop'){
        dragDepth.current=0;
        setDragging(false);
      }
    }
    function cancelDrag(){
      dragDepth.current=0;
      setDragging(false);
    }
    window.addEventListener('dragover',guard,true);
    window.addEventListener('drop',guard,true);
    window.addEventListener('dragend',cancelDrag);
    return()=>{
      mounted.current=false;
      window.removeEventListener('dragover',guard,true);
      window.removeEventListener('drop',guard,true);
      window.removeEventListener('dragend',cancelDrag);
    };
  },[]);

  async function handleFiles(files:File[], screenshotsOnly=false){
    if(busy||inFlight.current){
      setRejection('Wait until the current import finishes, then try again.');
      return;
    }
    const result=validateBookingImportFiles(files,{screenshotsOnly});
    if(result.kind==='invalid'){
      setRejection(result.error);
      return;
    }
    setRejection('');
    inFlight.current=true;
    setWorking(true);
    try{
      if(result.kind==='pdf')await onPdf(result.file);
      else await onScreenshots(result.files);
    }catch{
      // Existing import callbacks normally publish their own parsing errors.
      // An unexpected exception still needs an accessible local notice.
      if(mounted.current)setRejection('Could not start that import. Try another file or paste the booking text.');
    }finally{
      inFlight.current=false;
      if(mounted.current)setWorking(false);
    }
  }
  function onFileChange(event:ChangeEvent<HTMLInputElement>){
    const files=Array.from(event.currentTarget.files??[]);
    // Permit a repeated selection after validation or OCR failure.
    event.currentTarget.value='';
    if(files.length)void handleFiles(files);
  }
  function onDragEnter(event:DragEvent<HTMLDivElement>){
    if(!isBookingFileTransfer(event.dataTransfer))return;
    event.preventDefault();
    dragDepth.current++;
    if(!locked)setDragging(true);
  }
  function onDragOver(event:DragEvent<HTMLDivElement>){
    if(!isBookingFileTransfer(event.dataTransfer)&&dragDepth.current===0)return;
    event.preventDefault();
    event.dataTransfer.dropEffect=locked?'none':'copy';
    if(!locked)setDragging(true);
  }
  function onDragLeave(event:DragEvent<HTMLDivElement>){
    if(dragDepth.current===0)return;
    event.preventDefault();
    // Some browsers emit dragleave/dragenter as the pointer crosses icons.
    // The depth counter avoids a flickering drop target on child elements.
    dragDepth.current=Math.max(0,dragDepth.current-1);
    if(dragDepth.current===0)setDragging(false);
  }
  function onDrop(event:DragEvent<HTMLDivElement>){
    const files=filesFromBookingTransfer(event.dataTransfer);
    if(!files.length&&!isBookingFileTransfer(event.dataTransfer)&&dragDepth.current===0)return;
    event.preventDefault();
    event.stopPropagation();
    clearDrag();
    void handleFiles(files);
  }
  function onPaste(event:ClipboardEvent<HTMLDivElement>){
    const files=filesFromBookingTransfer(event.clipboardData);
    if(!files.length)return;
    event.preventDefault();
    void handleFiles(files,true);
  }

  return <div className="roam-booking-drop" ref={zone}
    onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop} onPaste={onPaste} aria-busy={locked}>
    <button type="button"
      className={'rbd-target'+(dragging&&!locked?' rbd-dragging':'')+(locked?' rbd-locked':'')}
      disabled={locked}
      aria-label="Import a PDF or screenshots. Browse local files"
      aria-describedby={descriptionId+(rejection?' '+noticeId:'')}
      onClick={()=>input.current?.click()}>
      <span className="rbd-icon" aria-hidden="true">{locked?<LoaderCircle size={29} strokeWidth={1.8}/>:<UploadCloud size={31} strokeWidth={1.8}/>}</span>
      <span className="rbd-title">{locked?'Working on your import…':dragging?'Drop your files to import':'Drag and drop a PDF or screenshots'}</span>
      <span className="rbd-subtitle">{locked?progress||'Processing locally on your device.':<>or <span className="rbd-browse">browse files</span> to import on any device</>}</span>
      <span className="rbd-types" aria-hidden="true"><span><FileText size={15}/> PDF</span><span><Camera size={15}/> JPG · PNG · WebP</span></span>
    </button>
    <input ref={input} type="file" accept={BOOKING_IMPORT_ACCEPT} multiple disabled={locked} hidden aria-label="Select booking PDF or screenshots" onChange={onFileChange}/>
    <p id={descriptionId} className="rbd-hint">One PDF up to 20 MB (12 pages), or up to 6 screenshots at 15 MB each. You can also paste screenshots. Files are read on this device.</p>
    {locked&&<p className="rbd-progress" role="status">{progress||'Working on your import…'}</p>}
    {rejection&&<p id={noticeId} className="rbd-rejection" role="alert"><CircleAlert size={17} aria-hidden="true"/>{rejection}</p>}
  </div>;
}
