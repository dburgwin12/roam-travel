/** Local-only PDF confirmation reader. The PDF engine, worker, fonts and OCR
 * assets are served by Roam. File bytes are passed to PDF.js in memory; no
 * reservation URL, PDF file, or extracted text is uploaded. */
import type * as PdfJs from 'pdfjs-dist';
import type { PDFPageProxy, TextItem } from 'pdfjs-dist/types/src/display/api';

export const MAX_BOOKING_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_BOOKING_PDF_PAGES = 12;
const MAX_OCR_PAGES = 6;
const MAX_TEXT_CHARS = 28000;
const MAX_PAGE_PX = 2400;
const PDF_TIME_LIMIT_MS = 60000;
const MIN_TEXT_CHARS = 50;
const MAX_PDF_PHOTOS = 6;
const MAX_PHOTO_PIXELS = 16_000_000;

export type PdfPhotoCandidate = {file:File; pageNumber:number; width:number; height:number};
export type PdfBookingResult = {text: string; pageCount: number; ocrPages: number; photos:PdfPhotoCandidate[]; listingUrl?:string};
type PdfRaster = {width:number;height:number;kind?:number;data?:Uint8Array|Uint8ClampedArray;bitmap?:ImageBitmap};
type Engine = typeof PdfJs;
type ReadOptions = {
  /** Local PDF.js assets directory (trailing slash). Node tests can use package paths. */
  assetBase: string;
  onProgress?: (status:string)=>void;
  /** Browser-only scanned page reader. Returns one string per input page. */
  scanPages?: (pages: PDFPageProxy[])=>Promise<string[]>;
  /** Injectable timeout for isolated tests. */
  timeoutMs?: number;
  /** Browsers use the local static assets from the worker. */
  useWorkerFetch?: boolean;
  /** Only the existing Airbnb URL classifier may return a public listing URL. */
  resolveListing?: (raw:string)=>string|undefined;
  /** Convert a decoded standalone PDF raster into a local review candidate. */
  encodePhoto?: (raster:PdfRaster,pageNumber:number,index:number)=>Promise<File|null>;
};

type Positioned = {value:string;x:number;y:number;width:number;height:number;end:boolean};
const inlineLabel = /^(?:hotel(?: name| address| city| location)?|property(?: name| title| address| city)?|listing(?: name| title)?|accommodation(?: name| address)?|(?:activity|tour|experience)(?: name)?|location|address|destination(?: city)?|city|arrival(?: date| time)?|departure(?: date| time)?|check[ -]?in(?: date| time)?|check[ -]?out(?: date| time)?|checkout(?: date| time)?|total(?: cost| amount| price)?(?:\s*\([A-Z]{3}\))?|grand total|booking total|reservation total|total stay price|total including taxes and fees|currency|guest count|number of guests|booked guests|guests|adults|children|rooms(?: booked| reserved)?|room count|number of rooms|bedrooms|beds|bathrooms|duration|meeting point)$/i;
const labelOnly = /^(?:check[ -]?in|check[ -]?out|checkout)$/i;

function pageLines(items: readonly TextItem[], page: PDFPageProxy): string {
  const viewport=page.getViewport({scale:1});
  // PDF drawing order is not necessarily reading order (e.g. check-in and
  // checkout often use two columns). Reconstruct visible rows by baseline.
  const positioned:Positioned[]=[];
  for(const item of items){
    if(!item.str.trim())continue;
    const [x,y]=viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
    if(!Number.isFinite(x)||!Number.isFinite(y))continue;
    positioned.push({value:item.str,x,y,width:Math.max(0,item.width),height:Math.max(1,item.height),end:item.hasEOL});
  }
  // Never allocate an unbounded number of line groups for a pathological page.
  if(positioned.length>20000)throw new Error('This PDF is too complex to import. Save only the booking pages and try again.');
  positioned.sort((a,b)=>a.y-b.y||a.x-b.x);
  const rows: {y:number; height:number; words:Positioned[]}[]=[];
  for(const item of positioned){
    const row=rows.at(-1);
    if(row&&Math.abs(row.y-item.y)<=Math.max(1, Math.min(4, Math.min(row.height,item.height)*.26))){row.words.push(item);}
    else rows.push({y:item.y,height:item.height,words:[item]});
  }
  return rows.map(row=>{
    const words=row.words.sort((a,b)=>a.x-b.x);
    let output='';
    let prev:Positioned|undefined;
    for(const word of words){
      const value=word.value.trim();
      if(!prev){output=value;prev=word;continue;}
      const gap=word.x-prev.x-prev.width;
      // PDF text may contain a separate label and value on the same baseline.
      // Make an explicit known label usable by the deterministic travel parser;
      // don't do this for the common side-by-side check-in/checkout label row.
      const colon=inlineLabel.test(output)&&!labelOnly.test(value)&&gap>=4;
      const space=colon||gap>=Math.min(2,prev.height*.15)||/\s$/.test(prev.value)||/^\s/.test(word.value)||prev.end;
      output+=(colon?': ':space?' ':'')+value;
      prev=word;
    }
    return output.replace(/\s+/g,' ').trim();
  }).filter(Boolean).join('\n');
}

/** Accept only a photo-sized standalone embedded raster, not tiny icons,
 * avatars, a full-page scan, or a page rendering with booking details. */
export function plausiblePdfPhoto(width:number,height:number,displayWidth:number,displayHeight:number,pageWidth:number,pageHeight:number){
  if(![width,height,displayWidth,displayHeight,pageWidth,pageHeight].every(n=>Number.isFinite(n)&&n>0))return false;
  const aspect=width/height;
  return width>=480&&height>=300&&width*height<=MAX_PHOTO_PIXELS&&aspect>=.65&&aspect<=3.2&&
    Math.min(displayWidth,displayHeight)>=90&&displayWidth*displayHeight<.72*pageWidth*pageHeight&&
    !(displayWidth>=.88*pageWidth&&displayHeight>=.82*pageHeight);
}

async function findPdfPhotos(engine:Engine,page:PDFPageProxy,encode:NonNullable<ReadOptions['encodePhoto']>,limit:number):Promise<PdfPhotoCandidate[]>{
  const ops=await page.getOperatorList();
  const viewport=page.getViewport({scale:1});
  const seen=new Set<string>();
  const photos:PdfPhotoCandidate[]=[];
  const stack:number[][]=[];
  let matrix=[1,0,0,1,0,0];
  for(let index=0;index<ops.fnArray.length&&photos.length<limit;index++){
    const op=ops.fnArray[index], args=ops.argsArray[index];
    if(op===engine.OPS.save){stack.push(matrix.slice());continue;}
    if(op===engine.OPS.restore){matrix=stack.pop()??matrix;continue;}
    if(op===engine.OPS.transform){matrix=engine.Util.transform(matrix,args);continue;}
    if(op===engine.OPS.paintFormXObjectBegin){stack.push(matrix.slice());if(args?.[0])matrix=engine.Util.transform(matrix,args[0]);continue;}
    if(op===engine.OPS.paintFormXObjectEnd){matrix=stack.pop()??matrix;continue;}
    if(op!==engine.OPS.paintImageXObject&&op!==engine.OPS.paintInlineImageXObject)continue;
    const displayWidth=Math.hypot(matrix[0],matrix[1]),displayHeight=Math.hypot(matrix[2],matrix[3]);
    if(Math.min(displayWidth,displayHeight)<90)continue;
    let raster:PdfRaster|undefined;
    const id=args?.[0];
    if(typeof id==='string'){
      if(seen.has(id)||!plausiblePdfPhoto(args[1],args[2],displayWidth,displayHeight,viewport.width,viewport.height))continue;
      seen.add(id);
      const holder=id.startsWith('g_')?page.commonObjs:page.objs;
      let timer:ReturnType<typeof setTimeout>|undefined;
      try{raster=await Promise.race([new Promise<PdfRaster>(resolve=>holder.get(id,resolve)),new Promise<undefined>(resolve=>{timer=setTimeout(()=>resolve(undefined),2000);})]);}
      finally{if(timer)clearTimeout(timer);}
    }else if(id&&typeof id==='object')raster=id as PdfRaster;
    if(!raster||!plausiblePdfPhoto(raster.width,raster.height,displayWidth,displayHeight,viewport.width,viewport.height))continue;
    if(!raster.bitmap&&(!raster.data||![engine.ImageKind.RGB_24BPP,engine.ImageKind.RGBA_32BPP].includes(raster.kind??-1)))continue;
    const file=await encode(raster,page.pageNumber,photos.length);
    if(file)photos.push({file,pageNumber:page.pageNumber,width:raster.width,height:raster.height});
  }
  return photos;
}

export async function extractBookingPdfText(engine:Engine,bytes:Uint8Array,options:ReadOptions):Promise<PdfBookingResult>{
  if(bytes.byteLength===0||bytes.byteLength>MAX_BOOKING_PDF_BYTES)throw new Error('Choose a PDF under 20 MB.');
  // Real PDF header must occur in the first 1024 bytes (per PDF readers).
  const header=new TextDecoder('ascii').decode(bytes.subarray(0,1024));
  if(!header.includes('%PDF-'))throw new Error('This file is not a valid PDF.');
  const base=options.assetBase;
  const task=engine.getDocument({data:bytes,cMapUrl:base+'cmaps/',cMapPacked:true,
    standardFontDataUrl:base+'standard_fonts/',wasmUrl:base+'wasm/',iccUrl:base+'iccs/',
    useWorkerFetch:options.useWorkerFetch??true,verbosity:0,stopAtErrors:true,
    isEvalSupported:false,enableXfa:false,maxImageSize:16_000_000,canvasMaxAreaInBytes:64*1024*1024});
  let timeout:ReturnType<typeof setTimeout>|undefined;
  const extract=async()=>{
    const doc=await task.promise;
    if(doc.numPages>MAX_BOOKING_PDF_PAGES)throw new Error('This PDF has more than 12 pages. Save only the booking pages and try again.');
    const texts:string[]=[];
    const photos:PdfPhotoCandidate[]=[];
    const listings=new Set<string>();
    const recordListing=(raw:unknown)=>{if(typeof raw==='string'&&raw.length<=2048){const listing=options.resolveListing?.(raw);if(listing)listings.add(listing);}};
    const sparse: {index:number;page:PDFPageProxy}[]=[];
    let totalLength=0;
    for(let pageNumber=1;pageNumber<=doc.numPages;pageNumber++){
      options.onProgress?.('Reading PDF page '+pageNumber+' of '+doc.numPages+'…');
      const page=await doc.getPage(pageNumber);
      const content=await page.getTextContent();
      const text=pageLines(content.items.filter((item):item is TextItem=>'str' in item),page);
      totalLength+=text.length;
      if(totalLength>MAX_TEXT_CHARS)throw new Error('This PDF contains too much text. Save only the relevant booking pages.');
      texts.push(text);
      if(options.resolveListing){
        for(const url of text.match(/https:\/\/[^\s<>"']+/gi)??[])recordListing(url);
        try {
          for(const annotation of await page.getAnnotations({intent:'display'}))if(annotation?.subtype==='Link')recordListing(annotation.url);
        }catch{/* Annotation links are optional; never fetch them. */}
      }
      const hasText=text.replace(/[^\p{L}\p{N}]/gu,'').length>=MIN_TEXT_CHARS;
      if(!hasText&&options.scanPages)sparse.push({index:texts.length-1,page});
      else{
        // Never offer the raster of a sparse/scan-only page as a photo.
        if(hasText&&options.encodePhoto&&photos.length<MAX_PDF_PHOTOS){
          options.onProgress?.('Finding embedded photos on PDF page '+pageNumber+'…');
          try{photos.push(...await findPdfPhotos(engine,page,options.encodePhoto,MAX_PDF_PHOTOS-photos.length));}
          catch{/* A malformed embedded picture must not block reliable booking text. */}
        }
        page.cleanup();
      }
    }
    return {texts,sparse,doc,photos,listings};
  };
  try{
    const initial=await Promise.race([extract(),new Promise<never>((_,reject)=>{
      timeout=setTimeout(()=>reject(new Error('Reading this PDF took too long. Try a smaller PDF or screenshots.')),options.timeoutMs??PDF_TIME_LIMIT_MS);
    })]);
    if(timeout)clearTimeout(timeout);
    const {texts,sparse,doc,photos,listings}=initial;
    if(sparse.length>MAX_OCR_PAGES)throw new Error('This PDF contains more than six scanned pages. Save only the relevant pages or use screenshots.');
    if(sparse.length&&options.scanPages){
      options.onProgress?.('Recognizing scanned PDF pages locally…');
      const recognized=await options.scanPages(sparse.map(entry=>entry.page));
      if(recognized.length!==sparse.length)throw new Error('Could not read all scanned PDF pages.');
      for(const [index,item] of sparse.entries()){
        const scan=recognized[index].trim();
        // Prefer the visible scan for sparse text pages, to avoid duplicating
        // labels from a partial hidden text layer. Keep text when scan is empty.
        if(scan)texts[item.index]=scan;
        item.page.cleanup();
      }
    }
    const text=texts.join('\n\n').trim();
    if(!text)throw new Error('No readable text was found. Try a clearer PDF or copy the reservation details.');
    if(text.length>MAX_TEXT_CHARS)throw new Error('This PDF contains too much text. Save only the relevant booking pages.');
    return {text,pageCount:doc.numPages,ocrPages:sparse.length,photos,...(listings.size===1?{listingUrl:[...listings][0]}:{})};
  }catch(error){
    // Never surface PDF internals or document contents in the UI or logs.
    if(error instanceof Error && error.name==='PasswordException')throw new Error('This PDF is password-protected. Save an unlocked copy or use screenshots.');
    if(error instanceof Error && /^(?:This PDF |Reading this PDF |No readable text |Could not read all scanned PDF )/.test(error.message))throw error;
    throw new Error('Could not read this PDF. Try saving it again, or use screenshots or copied text.');
  }finally{
    if(timeout)clearTimeout(timeout);
    await task.destroy().catch(()=>{});
  }
}

/** Use the local module rather than bundling PDF.js into the initial route. */
export async function readBookingPdf(file:File,onProgress:(status:string)=>void,recognize:(files:File[],progress?:(status:string)=>void)=>Promise<string[]>,resolveListing?:ReadOptions['resolveListing'],extractPhotos=true):Promise<PdfBookingResult>{
  if(file.size<=0||file.size>MAX_BOOKING_PDF_BYTES)throw new Error('Choose a PDF under 20 MB.');
  if(!(file.type==='application/pdf'||(!file.type&&/\.pdf$/i.test(file.name))))throw new Error('Choose a PDF file.');
  const base=window.location.origin+'/pdf/';
  onProgress('Preparing the local PDF reader…');
  const engine=await import(/* webpackIgnore: true */ base+'pdf.min.mjs') as Engine;
  engine.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
  return extractBookingPdfText(engine,new Uint8Array(await file.arrayBuffer()),{assetBase:base,onProgress,resolveListing,encodePhoto:extractPhotos?async(raster,pageNumber,index)=>{
    // Decode only the standalone candidate into an in-memory canvas. Do not
    // crop or expose arbitrary PDF content and never upload without user review.
    const source=document.createElement('canvas');source.width=raster.width;source.height=raster.height;
    const output=document.createElement('canvas');
    try{
      const ctx=source.getContext('2d');if(!ctx)return null;
      if(raster.bitmap)ctx.drawImage(raster.bitmap,0,0);
      else if(raster.data){
        const pixels=raster.width*raster.height;
        const rgba=new Uint8ClampedArray(pixels*4);
        if(raster.kind===engine.ImageKind.RGBA_32BPP&&raster.data.length===rgba.length)rgba.set(raster.data);
        else if(raster.kind===engine.ImageKind.RGB_24BPP&&raster.data.length===pixels*3){
          for(let pixel=0,i=0,j=0;pixel<pixels;pixel++,i+=3,j+=4){rgba[j]=raster.data[i];rgba[j+1]=raster.data[i+1];rgba[j+2]=raster.data[i+2];rgba[j+3]=255;}
        }else return null;
        ctx.putImageData(new ImageData(rgba,raster.width,raster.height),0,0);
      }else return null;
      const ratio=Math.min(1,1600/Math.max(raster.width,raster.height));
      output.width=Math.max(1,Math.round(raster.width*ratio));output.height=Math.max(1,Math.round(raster.height*ratio));
      const target=output.getContext('2d');if(!target)return null;
      target.fillStyle='#fff';target.fillRect(0,0,output.width,output.height);target.drawImage(source,0,0,output.width,output.height);
      const blob=await new Promise<Blob|null>(resolve=>output.toBlob(resolve,'image/jpeg',.86));
      return blob?new File([blob],'pdf-photo-'+pageNumber+'-'+(index+1)+'.jpg',{type:'image/jpeg'}):null;
    }finally{source.width=0;source.height=0;output.width=0;output.height=0;}
  }:undefined,scanPages:async pages=>{
    // Process one rendered page at a time. Page pixels and OCR never leave the browser.
    const files:File[]=[];
    for(const [index,page] of pages.entries()){
      onProgress('Preparing scanned PDF page '+(index+1)+' of '+pages.length+'…');
      const unit=page.getViewport({scale:1});
      const scale=Math.min(2.5,MAX_PAGE_PX/Math.max(unit.width,unit.height));
      const viewport=page.getViewport({scale});
      if(!Number.isFinite(viewport.width)||!Number.isFinite(viewport.height)||viewport.width<1||viewport.height<1)throw new Error('This PDF contains an unsupported page size.');
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
      try{
        const render=page.render({canvas,viewport,annotationMode:engine.AnnotationMode.DISABLE,background:'#ffffff'});
        let timer:ReturnType<typeof setTimeout>|undefined;
        try{await Promise.race([render.promise,new Promise<never>((_,reject)=>{timer=setTimeout(()=>{render.cancel();reject(new Error('Reading this PDF page took too long.'));},20000);})]);}
        finally{if(timer)clearTimeout(timer);}
        const blob=await new Promise<Blob|null>((resolve)=>canvas.toBlob(resolve,'image/png'));
        if(!blob)throw new Error('Could not prepare a scanned PDF page.');
        files.push(new File([blob],'pdf-page.png',{type:'image/png'}));
      }finally{canvas.width=0;canvas.height=0;}
    }
    return recognize(files,message=>onProgress(message.replace(/screenshot/gi,'scanned PDF page')));
  }});
}
