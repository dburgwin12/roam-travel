'use client';
import {useEffect,useState} from 'react';
import {ImagePlus} from 'lucide-react';

export default function PdfPhotoPicker({photos,selected,onChoose,disabled}:{photos:File[];selected:File|null;onChoose:(file:File)=>void;disabled?:boolean}){
  const [previews,setPreviews]=useState<{file:File;url:string}[]>([]);
  useEffect(()=>{
    const items=photos.map(file=>({file,url:URL.createObjectURL(file)}));setPreviews(items);
    return()=>items.forEach(item=>URL.revokeObjectURL(item.url));
  },[photos]);
  if(!photos.length)return null;
  return <div className="travel-pdf-photos"><h3><ImagePlus size={19}/> Photos found in your PDF</h3><p>{selected&&photos.includes(selected)?'A photo is selected. You can replace or remove it before saving.':'Choose a suitable property or activity photo.'} Only share photos you have permission to share; never select identity or payment documents.</p><div className="travel-pdf-grid">{previews.map(({file,url},index)=><button key={url} type="button" className="travel-pdf-choice" aria-pressed={selected===file} disabled={disabled} onClick={()=>onChoose(file)}>
    {/* Local object URLs cannot be loaded by the Next image optimizer. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={url} alt={'PDF photo '+(index+1)}/><span>{selected===file?'Selected':'Choose photo '+(index+1)}</span></button>)}</div></div>;
}
