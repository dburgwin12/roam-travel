export type PhotoAttribution = { title:string; artist:string; license:string; source:string; licenseUrl:string };
export type LicensedPhoto = { url:string; attribution:PhotoAttribution };

const MAX_IMAGE_BYTES=8*1024*1024;
const licenses:Record<string,string>={
  'CC BY 2.0':'https://creativecommons.org/licenses/by/2.0/',
  'CC BY 2.5':'https://creativecommons.org/licenses/by/2.5/',
  'CC BY 3.0':'https://creativecommons.org/licenses/by/3.0/',
  'CC BY-SA 2.0':'https://creativecommons.org/licenses/by-sa/2.0/',
  'CC BY-SA 2.5':'https://creativecommons.org/licenses/by-sa/2.5/',
  'CC BY-SA 3.0':'https://creativecommons.org/licenses/by-sa/3.0/',
  'CC BY 4.0':'https://creativecommons.org/licenses/by/4.0/',
  'CC BY-SA 4.0':'https://creativecommons.org/licenses/by-sa/4.0/',
  'CC0':'https://creativecommons.org/publicdomain/zero/1.0/',
  'Public domain':'https://commons.wikimedia.org/wiki/Help:Public_domain',
};

function readable(value:unknown,max=300):string|null {
  if(typeof value!=='string'||value.length>2000)return null;
  // Commons metadata can include links. Treat it as plain text, never markup.
  const text=value.replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim();
  return text&&text.length<=max&&!/[<>\x00-\x1f\x7f]/.test(text)?text:null;
}
function fixedLink(value:unknown,host:string|string[],prefix:string):URL|null {
  if(typeof value!=='string'||value.length>2048)return null;
  try{
    const url=new URL(value);
    if(url.protocol!=='https:'||!(Array.isArray(host)?host.includes(url.hostname):url.hostname===host)||url.username||url.password||url.port||!url.pathname.startsWith(prefix))return null;
    url.search='';url.hash='';return url;
  }catch{return null;}
}
type CommonsInfo={
  mime?:unknown;url?:unknown;thumburl?:unknown;descriptionurl?:unknown;
  extmetadata?:Record<string,{value?:unknown}>
};
function fileIdentity(name:string){return name.replace(/^File:/i,'').replace(/_/g,' ').normalize('NFKC').trim().toLowerCase();}
export function licensedCommonsPhoto(data:unknown,expectedFile?:string):LicensedPhoto|null {
  if(!data||typeof data!=='object')return null;
  const pages=(data as {query?:{pages?:Array<{title?:unknown;ns?:unknown;missing?:unknown;imageinfo?:CommonsInfo[]}>}}).query?.pages;
  if(!Array.isArray(pages)||pages.length!==1)return null;
  const page=pages[0],info=page.imageinfo?.[0],meta=info?.extmetadata;
  if(page.ns!==6||page.missing!==undefined||!info||!meta||!['image/jpeg','image/png','image/webp'].includes(String(info.mime)))return null;
  const title=readable(page.title),artist=readable(meta.Attribution?.value)||readable(meta.Artist?.value);
  const license=readable(meta.LicenseShortName?.value);
  if(!title||!artist||!license||!Object.hasOwn(licenses,license)||readable(meta.Restrictions?.value))return null;
  // Refuse missing/ambiguous or unexpected source metadata, non-Commons
  // content, and any image address outside the official HTTPS upload host.
  const source=fixedLink(info.descriptionurl,'commons.wikimedia.org','/wiki/File:');
  const url=fixedLink(info.thumburl??info.url,['upload.wikimedia.org','thumb.wikimedia.org'],'/wikipedia/commons/');
  if(!source||!url||!/^\/(?:wikipedia\/commons\/)(?:thumb\/)?[a-f0-9]\/[a-f0-9]{2}\//i.test(url.pathname))return null;
  if(license!=='Public domain'){
    const raw=meta.LicenseUrl?.value;
    if(typeof raw!=='string')return null;
    const canonical=fixedLink(raw.replace(/^http:\/\/creativecommons\.org\//,'https://creativecommons.org/'),'creativecommons.org','/');
    if(!canonical||canonical.href.replace(/\/$/,'')!==licenses[license].replace(/\/$/,''))return null;
  }
  try{
    if(expectedFile&&fileIdentity(expectedFile)!==fileIdentity(title))return null;
    const sourceFile=decodeURIComponent(source.pathname.slice('/wiki/'.length));
    const parts=decodeURIComponent(url.pathname).split('/');
    const imageFile=parts[url.pathname.includes('/commons/thumb/')?6:5];
    if(!imageFile||fileIdentity(sourceFile)!==fileIdentity(title)||fileIdentity(imageFile)!==fileIdentity(title))return null;
    if(/(?:^|[ _(-])(?:flag|flags|coat of arms|coat_of_arms|logo|map|maps|locator|diagram|seal|emblem|symbol|chart)(?:$|[ _)\-.])/i.test(title))return null;
  }catch{return null;}
  return {url:url.href,attribution:{title:title.replace(/^File:/,''),artist,license,source:source.href,licenseUrl:licenses[license]}};
}

export function safePhotoAttribution(value:unknown):PhotoAttribution|null {
  if(!value||typeof value!=='object')return null;
  const a=value as PhotoAttribution;
  const title=readable(a.title),artist=readable(a.artist),license=readable(a.license);
  const source=fixedLink(a.source,'commons.wikimedia.org','/wiki/File:');
  if(!title||!artist||!license||!Object.hasOwn(licenses,license)||!source||a.licenseUrl!==licenses[license])return null;
  return {title,artist,license,source:source.href,licenseUrl:licenses[license]};
}

async function getJson(url:URL,signal:AbortSignal):Promise<unknown> {
  const r=await fetch(url.href,{signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',mode:'cors'});
  if(!r.ok||Number(r.headers.get('content-length')||0)>100000)return null;
    if(!r.body)return null;const reader=r.body.getReader(),decoder=new TextDecoder();let bytes=0,body='';
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>100000){await reader.cancel();return null;}body+=decoder.decode(value,{stream:true});}
  return JSON.parse(body+decoder.decode());
}
export async function importWikipediaPhoto(candidate:URL|null):Promise<{file:File;attribution:PhotoAttribution}|null>{
  if(!candidate||candidate.origin!=='https://en.wikipedia.org'||candidate.pathname!=='/w/api.php'||candidate.username||candidate.password)return null;
  const title=candidate.searchParams.get('titles');
  if(!title||title.length>250||/[\x00-\x1f\x7f:|\\/?#@]/.test(title))return null;
  const page=new URL('https://en.wikipedia.org/w/api.php');
  page.search=new URLSearchParams({action:'query',titles:title,redirects:'1',format:'json',formatversion:'2',origin:'*'}).toString();
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
  try {
    page.searchParams.set('prop','pageimages');
    page.searchParams.set('piprop','name');
    page.searchParams.set('pilicense','free');
    const result=await getJson(page,controller.signal) as {query?:{pages?:Array<{ns?:number;pageimage?:string}>}}|null;
    const item=result?.query?.pages?.[0];
    if(item?.ns!==0||typeof item.pageimage!=='string'||item.pageimage.length>250||/[\x00-\x1f\x7f|:#]/.test(item.pageimage))return null;
    const commons=new URL('https://commons.wikimedia.org/w/api.php');
    commons.search=new URLSearchParams({action:'query',prop:'imageinfo',titles:'File:'+item.pageimage,iiprop:'url|mime|extmetadata',iiurlwidth:'960',iiextmetadatafilter:'LicenseShortName|LicenseUrl|Artist|Attribution|Restrictions',format:'json',formatversion:'2',origin:'*'}).toString();
    const photo=licensedCommonsPhoto(await getJson(commons,controller.signal),item.pageimage);
    if(!photo)return null;
    const response=await fetch(photo.url,{signal:controller.signal,credentials:'omit',redirect:'error',mode:'cors',referrerPolicy:'no-referrer'});
    const mime=response.headers.get('content-type')?.split(';')[0];
    if(!response.ok||!mime||!['image/jpeg','image/png','image/webp'].includes(mime)||Number(response.headers.get('content-length')||0)>MAX_IMAGE_BYTES||!response.body)return null;
    const reader=response.body.getReader(),chunks:Uint8Array<ArrayBuffer>[]=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_IMAGE_BYTES){await reader.cancel();return null;}chunks.push(new Uint8Array(value));}
    return {file:new File(chunks,'wikimedia-photo.'+(mime==='image/jpeg'?'jpg':mime==='image/png'?'png':'webp'),{type:mime}),attribution:photo.attribution};
  } catch{return null;}finally{clearTimeout(timer);}
}
