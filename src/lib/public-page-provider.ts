// Public-page imports are not a general-purpose web proxy. Each path and host
// is explicitly registered after checking reuse permissions and robots policy.
export type PublicPageSource = 'National Park Service' | 'Department of Conservation (NZ)';
export type PublicPageTarget = { source: PublicPageSource; url: string; host: string; path: string };
export type PublicPageDetails = { name: string; location?: string; duration?: string; description?: string; price?: number; currency?: string; priceBasis?: 'unspecified'; priceQualifier?: 'from' | 'exact' };
export type PublicPageImport = { details: PublicPageDetails; source: PublicPageSource; sourceUrl: string };

export function publicPageProvider(raw: unknown): PublicPageTarget | null {
  if (typeof raw !== 'string' || raw.length > 512) return null;
  const input = raw.trim();
  // Validate literal spelling; URL normalization could otherwise conceal dot
  // segments, backslashes, credential syntax, encoded slashes or a port.
  let match = /^https:\/\/(?:www\.)?nps\.gov(\/thingstodo\/[a-z0-9][a-z0-9-]{0,150}\.htm)$/.exec(input);
  if (match) {
    const host = 'www.nps.gov', path = match[1];
    return { source:'National Park Service',host,path,url:'https://'+host+path };
  }
  match = /^https:\/\/www\.doc\.govt\.nz(\/parks-and-recreation\/places-to-go\/[a-z0-9-]{1,80}\/places\/[a-z0-9-]{1,100}\/things-to-do\/tracks\/[a-z0-9-]{1,100}\/?$)/.exec(input);
  if (match) {
    const host = 'www.doc.govt.nz', path = match[1].replace(/\/$/,'')+'/';
    return { source:'Department of Conservation (NZ)',host,path,url:'https://'+host+path };
  }
  return null;
}

type JsonRecord = Record<string,unknown>;
const object = (value:unknown):JsonRecord|null => value!==null&&typeof value==='object'&&!Array.isArray(value)?value as JsonRecord:null;
const MAX_HTML = 1_200_000;

function clean(value: unknown, max=200): string | undefined {
  if (typeof value !== 'string' || value.length>4000) return undefined;
  const plain=value.replace(/&(?:amp|quot|apos|nbsp|lt|gt|ndash|mdash|#\d{1,7}|#x[\da-f]{1,6});/gi, raw=>{
    const name=raw.slice(1,-1).toLowerCase();
    const entities:Record<string,string>={amp:'&',quot:'"',apos:"'",nbsp:' ',lt:'<',gt:'>',ndash:'–',mdash:'—'};
    if(Object.hasOwn(entities,name))return entities[name];
    const cp=name.startsWith('#x')?Number.parseInt(name.slice(2),16):Number(name.slice(1));
    return Number.isInteger(cp)&&cp>0&&cp<=0x10ffff&&!(cp>=0xd800&&cp<=0xdfff)?String.fromCodePoint(cp):raw;
  }).replace(/\s+/g,' ').trim();
  return plain&&plain.length<=max&&!/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(plain)?plain:undefined;
}

function attributes(tag:string):Record<string,string>{
  const result:Record<string,string>=Object.create(null);
  for(const m of tag.matchAll(/([a-zA-Z][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)){
    const key=m[1].toLowerCase();
    if(Object.hasOwn(result,key)){delete result[key]; return Object.create(null);}
    result[key]=m[2]??m[3]??m[4];
  }
  return result;
}

function metadata(html:string){
  const head=html.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i)?.[1]??'';
  const stripped=head.replace(/<!--[\s\S]*?-->/g,'').replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,'');
  const data:Record<string,string>=Object.create(null), seen=new Set<string>();
  for(const tag of stripped.matchAll(/<meta\s+((?:"[^"]*"|'[^']*'|[^'"<>])*)>/gi)){
    const attr=attributes(tag[1]),key=(attr.property??attr.name)?.toLowerCase();
    if(!key||!attr.content)continue;
    if(seen.has(key)){if(data[key]!==attr.content)delete data[key];continue;}
    seen.add(key);data[key]=attr.content;
  }
  return (key:string)=>clean(data[key.toLowerCase()], key==='og:url'?512:250);
}

function unique(values:(string|undefined)[]):string|undefined{
  const valid=[...new Set(values.filter((value):value is string=>!!value))];
  return valid.length===1?valid[0]:undefined;
}
function actualDuration(raw:unknown):string|undefined{
  const value=clean(raw,80);
  if(!value)return undefined;
  const match=/^(\d{1,3}(?:\.\d+)?)\s*(?:[-–—]\s*(\d{1,3}(?:\.\d+)?)\s*)?(minutes?|mins?|hours?|hrs?|days?)\.?$/i.exec(value);
  if(match){
    const start=Number(match[1]),end=match[2]?Number(match[2]):start;
    if(start<=0||end<start)return undefined;
    const unit=/^m/i.test(match[3])?'min':/^h/i.test(match[3])?'hr':'day';
    return (match[2]?match[1]+'–'+match[2]:match[1])+' '+unit+(unit==='day'&&end!==1?'s':'');
  }
  const iso=/^P(?:(\d{1,2})D)?(?:T(?:(\d{1,3})H)?(?:(\d{1,2})M)?)?$/.exec(value);
  if(iso){
    const parts=[iso[1]&&Number(iso[1])?Number(iso[1])+' day'+(Number(iso[1])===1?'':'s'):'',iso[2]&&Number(iso[2])?Number(iso[2])+' hr':'',iso[3]&&Number(iso[3])?Number(iso[3])+' min':''];
    return parts.filter(Boolean).join(' ')||undefined;
  }
  return undefined;
}
function schemaType(value:unknown, types:string[]):boolean {
  return (Array.isArray(value)?value:[value]).some(item=>typeof item==='string'&&types.includes(item.replace(/^https?:\/\/schema\.org\//,'')));
}
function samePage(value:unknown,target:PublicPageTarget):boolean {
  // The metadata identity is not a network destination. It must still match
  // the requested allowlisted product page; fragments are not accepted.
  return publicPageProvider(value)?.url===target.url;
}
/** Reusable conservative JSON-LD fallback only for allowlisted sources, never a
 * price extracted from unrelated carousels, ads or a generic provider logo. */
function structuredActivity(html:string,target:PublicPageTarget,expectedName:string):JsonRecord|null{
  const nodes:JsonRecord[]=[];
  let scripts=0;
  for(const match of html.matchAll(/<script\b([^>]*?)>([\s\S]*?)<\/script\s*>/gi)){
    if(attributes(match[1]).type?.toLowerCase()!=='application/ld+json')continue;
    if(++scripts>8)return null;
    if(match[2].length>200_000)continue;
    try {
      const json:unknown=JSON.parse(match[2]);
      const roots=Array.isArray(json)?json:[json];
      const candidates=roots.flatMap(root=>{
        const obj=object(root);return obj&&Array.isArray(obj['@graph'])?[obj,...obj['@graph']]:[root];
      });
      if(candidates.length>100)return null;
      for(const item of candidates){
        const node=object(item);
        if(!node||!schemaType(node['@type'],['Product','TouristTrip','TouristAttraction','Event','Trip']))continue;
        if(clean(node.name)!==expectedName||!samePage(node.url??node['@id'],target))continue;
        nodes.push(node);
      }
    }catch{/* Invalid metadata is not executable code and is ignored. */}
  }
  return nodes.length===1?nodes[0]:null;
}
function schemaLocation(node:JsonRecord|null):string|undefined{
  const loc=object(node?.location);
  return clean(loc?.name??node?.location);
}
function schemaPricing(node:JsonRecord|null,target:PublicPageTarget):Pick<PublicPageDetails,'price'|'currency'|'priceBasis'|'priceQualifier'>{
  if(!node||!schemaType(node['@type'],['Product','TouristTrip','Event','Trip']))return {};
  const offer=object(node.offers);
  if(!offer||!samePage(offer.url,target))return {};
  const aggregate=schemaType(offer['@type'],['AggregateOffer']);
  if(!aggregate&&!schemaType(offer['@type'],['Offer']))return {};
  const raw=aggregate?offer.lowPrice:offer.price;
  const price=typeof raw==='number'?raw:typeof raw==='string'&&/^\d+(?:\.\d{1,2})?$/.test(raw)?Number(raw):NaN;
  const currency=typeof offer.priceCurrency==='string'&&/^[A-Z]{3}$/.test(offer.priceCurrency)?offer.priceCurrency:undefined;
  if(!Number.isFinite(price)||price<0||price>1_000_000||!currency||
    (typeof offer.availability==='string'&&/(SoldOut|OutOfStock|Discontinued)/i.test(offer.availability)))return {};
  return {price,currency,priceBasis:'unspecified',priceQualifier:aggregate?'from':'exact'};
}

function textContent(html:string,max=200):string|undefined{
  return clean(html.replace(/<[^>]*>/g,' '),max);
}
function npsAccordion(html:string,label:string):string|undefined{
  const values=[];
  for(const entry of html.matchAll(/<div\s+class="InfoAccordian__Item__Title">([\s\S]{0,500}?)<\/div>\s*<div\s+class="InfoAccordian__Item__Value">([\s\S]{0,1000}?)<\/div>/gi)){
    if(textContent(entry[1])===label)values.push(textContent(entry[2]));
  }
  return unique(values);
}
function parseNps(html:string,structuredHtml:string,target:PublicPageTarget,meta:ReturnType<typeof metadata>):PublicPageDetails|null{
  const header=html.match(/<header\b[^>]*class="ThingsToDo__Header"[^>]*>([\s\S]{0,6000}?)<\/header>/i)?.[1];
  if(!header||!/<p\b[^>]*class="ThingsToDo__Kicker"[^>]*>\s*Thing to Do\s*<\/p>/i.test(header))return null;
  const name=textContent(header.match(/<h1\b[^>]*>([\s\S]{0,1000}?)<\/h1>/i)?.[1]??'');
  if(!name||meta('og:title')!==name+' (U.S. National Park Service)')return null;
  const park=textContent(header.match(/<p\b[^>]*class="RelatedParksSubtitle"[^>]*>([\s\S]{0,2500}?)<\/p>/i)?.[1]??'');
  const specific=npsAccordion(html,'Location');
  const structured=structuredActivity(structuredHtml,target,name);
  const location=specific&&park&&specific!==park?specific+', '+park:specific??park??schemaLocation(structured);
  const duration=actualDuration(npsAccordion(html,'Duration'))??actualDuration(structured?.duration);
  // Even "no activity fee" does not establish a free excursion (park entrance,
  // permits, transportation or tours may cost separately); preserve unknown.
  return {name,...(location?{location}:{}),...(duration?{duration}:{}),description:'Source: U.S. National Park Service. Check the original activity page for fees, hours, current conditions and access.'};
}
function parseDoc(html:string,structuredHtml:string,target:PublicPageTarget,meta:ReturnType<typeof metadata>):PublicPageDetails|null{
  if(meta('idio:_TypeShortName')!=='TrackAndWalkProfilePage')return null;
  const heading=textContent(html.match(/<doc-page-title\b[^>]*id="main-heading"[^>]*>([\s\S]{0,1000}?)<\/doc-page-title>/i)?.[1]??'');
  if(!heading||meta('og:title')!==heading)return null;
  const place=textContent(html.match(/<a\b[^>]*class="where-park"[^>]*>([\s\S]{0,500}?)<\/a>/i)?.[1]??'');
  const region=meta('idio:Location');
  const structured=structuredActivity(structuredHtml,target,heading);
  const location=place&&region&&place!==region?place+', '+region+', New Zealand':place?place+', New Zealand':region?region+', New Zealand':schemaLocation(structured);
  const duration=actualDuration(meta('idio:Completiontime'))??actualDuration(structured?.duration);
  return {name:heading,...(location?{location}:{}),...(duration?{duration}:{}),...schemaPricing(structured,target),description:'Source: Department of Conservation (NZ), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Check the source for access, fees and notifications.'};
}

export function parsePublicActivityPage(html:string,sourceUrl:string):PublicPageImport|null{
  const target=publicPageProvider(sourceUrl);
  if(!target||typeof html!=='string'||html.length>MAX_HTML)return null;
  const meta=metadata(html);
  if(!samePage(meta('og:url'),target))return null;
  // Prevent markup inside scripts, comments or templates from becoming visible
  // heading/accordion evidence. JSON-LD is evaluated separately above.
  const uncommented=html.replace(/<!--[\s\S]*?-->/g,'');
  const textHtml=uncommented.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,'').replace(/<template\b[^>]*>[\s\S]*?<\/template\s*>/gi,'');
  const details=target.source==='National Park Service'?parseNps(textHtml,uncommented,target,meta):parseDoc(textHtml,uncommented,target,meta);
  return details?{details,source:target.source,sourceUrl:target.url}:null;
}
