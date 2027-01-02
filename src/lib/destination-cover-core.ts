/** Deterministic, keyless city and cover matching. No arbitrary URLs or page
 * scraping. Only Open-Meteo geocoding and official MediaWiki APIs are used. */
export interface DestinationCity {
  id: number;
  name: string;
  country: string;
  countryCode: string;
  region?: string;
  latitude: number;
  longitude: number;
  feature: string;
  population: number;
}
export interface CoverAttribution {
  title: string;
  artist: string;
  license: string;
  source: string;
  licenseUrl: string;
}
export type CoverMode = 'default' | 'automatic' | 'manual' | 'none';
export interface CoverCityImage { url: string; attribution: CoverAttribution; }
type Obj = Record<string, unknown>;

const GEO='https://geocoding-api.open-meteo.com/v1/search';
const WIKI='https://en.wikipedia.org/w/api.php';
const COMMONS='https://commons.wikimedia.org/w/api.php';
export const COVER_LICENSES: Record<string,string> = {
  'CC BY 2.0':'https://creativecommons.org/licenses/by/2.0/',
  'CC BY 2.5':'https://creativecommons.org/licenses/by/2.5/',
  'CC BY 3.0':'https://creativecommons.org/licenses/by/3.0/',
  'CC BY 4.0':'https://creativecommons.org/licenses/by/4.0/',
  'CC BY-SA 2.0':'https://creativecommons.org/licenses/by-sa/2.0/',
  'CC BY-SA 2.5':'https://creativecommons.org/licenses/by-sa/2.5/',
  'CC BY-SA 3.0':'https://creativecommons.org/licenses/by-sa/3.0/',
  'CC BY-SA 4.0':'https://creativecommons.org/licenses/by-sa/4.0/',
  'CC0':'https://creativecommons.org/publicdomain/zero/1.0/',
  'Public domain':'https://commons.wikimedia.org/wiki/Help:Public_domain',
};
export const CARTAGENA_COVER_ATTRIBUTION:CoverAttribution={
  title:'Streetsofcartagena.jpg',artist:'Cbrough',license:'Public domain',
  source:'https://commons.wikimedia.org/wiki/File:Streetsofcartagena.jpg',
  licenseUrl:COVER_LICENSES['Public domain'],
};

function object(value:unknown):Obj|null {return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Obj:null;}
function text(value:unknown,max=100):string|undefined {
  if(typeof value!=='string')return undefined;
  const t=value.trim();
  return t&&t.length<=max&&!/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(t)?t:undefined;
}
export function normalizeDestination(value:string):string {
  return value.normalize('NFKD').replace(/\p{M}/gu,'').trim().toLowerCase().replace(/\s+/g,' ').replace(/\s*,\s*/g,',');
}
function cityTerm(value:string):boolean {
  return /^[\p{L}\p{M}][\p{L}\p{M} .’'\-]{1,59}$/u.test(value);
}
function areaName(value:string):string {
  return normalizeDestination(value).replace(/^(?:department of|departamento de|province of|provincia de|region of)\s+/u,'').replace(/\s+(?:department|province|state|region)$/u,'');
}
export function parseCitySearch(input:string):{city:string;qualifiers:string[]}|null {
  if(typeof input!=='string'||input.length>120||/[\x00-\x1f\x7f]/u.test(input))return null;
  const parts=input.split(',').map(term=>term.trim());
  if(parts.length>3||!cityTerm(parts[0]))return null;
  if(parts.slice(1).some(part=>part!==''&&!/^[\p{L}\p{M}][\p{L}\p{M} .’'\-]{0,59}$/u.test(part)))return null;
  return {city:parts[0],qualifiers:parts.slice(1).filter(Boolean)};
}
export function citySearchRequest(input:string):URL|null {
  const query=parseCitySearch(input);if(!query)return null;
  const request=new URL(GEO);
  // The provider's city name supports prefix search. Country/region prefixes
  // are filtered locally so an unfinished qualifier does not block results.
  request.search=new URLSearchParams({name:query.city,count:'50',language:'en',format:'json'}).toString();
  return request;
}
export function cityFromGeocode(value:unknown):DestinationCity|null {
  const row=object(value);const name=text(row?.name);const country=text(row?.country);const countryCode=text(row?.country_code,2);
  const region=text(row?.admin1);const feature=text(row?.feature_code,12);
  const {id,latitude,longitude,population}=row??{};
  if(typeof id!=='number'||!Number.isSafeInteger(id)||id<1||!name||!country||!countryCode||!/^[A-Z]{2}$/.test(countryCode)||
    !feature||!/^PPL[A-Z0-9]*$/.test(feature)||typeof latitude!=='number'||!Number.isFinite(latitude)||Math.abs(latitude)>90||
    typeof longitude!=='number'||!Number.isFinite(longitude)||Math.abs(longitude)>180)return null;
  return {id,name,country,countryCode,region,latitude,longitude,feature,population:typeof population==='number'&&Number.isFinite(population)&&population>0?population:0};
}
export function destinationLabel(city:DestinationCity):string {
  const parts=[city.name];
  if(city.region&&normalizeDestination(city.region)!==normalizeDestination(city.name)&&normalizeDestination(city.region)!==normalizeDestination(city.country))parts.push(city.region);
  parts.push(city.country);return parts.join(', ');
}
export function parseCitySuggestions(input:string,data:unknown):DestinationCity[] {
  const query=parseCitySearch(input);
  const rows=object(data)?.results;
  if(!query||!Array.isArray(rows))return [];
  const cityPrefix=normalizeDestination(query.city);
  const found=rows.slice(0,50).flatMap(row=>{
    const city=cityFromGeocode(row);if(!city||!normalizeDestination(city.name).startsWith(cityPrefix))return [];
    const qualifiers=[city.country,city.countryCode,city.region??'',areaName(city.region??'')].map(normalizeDestination);
    if(query.qualifiers.some(part=>!qualifiers.some(value=>value.startsWith(normalizeDestination(part)))))return [];
    return [city];
  });
  const groups=new Map<string,DestinationCity[]>();
  for(const city of found){
    const key=normalizeDestination(destinationLabel(city));
    const group=groups.get(key)??[];
    if(!group.some(item=>item.id===city.id))group.push(city);
    groups.set(key,group);
  }
  const result:DestinationCity[]=[];
  for(const group of groups.values()){
    if(group.length===1){result.push(group[0]);continue;}
    // A unique established administrative city may share a regional name
    // with nearby hamlets. Never collapse two competing meaningful cities.
    const major=group.filter(city=>/^PPL(?:C|A\d?)$/.test(city.feature)&&city.population>=100000);
    if(major.length===1&&group.every(city=>city===major[0]||(/^PPL(?:L|X)?$/.test(city.feature)&&city.population<10000)))result.push(major[0]);
  }
  return result.slice(0,8);
}
export function suggestTripName(destination:string,startDate:string|null|undefined,selected?:DestinationCity|null,calendarYear=new Date().getFullYear()):string {
  const first=selected&&normalizeDestination(destinationLabel(selected))===normalizeDestination(destination)?selected.name:destination.split(',')[0]?.trim();
  if(!first)return '';
  const year=/^\d{4}-\d{2}-\d{2}$/.test(startDate??'')?Number(startDate!.slice(0,4)):calendarYear;
  return `${first.slice(0,190)} ${year}`;
}
export function isCartagenaColombiaDestination(value:string):boolean {
  const parts=value.split(',').map(normalizeDestination);
  return parts.length>=2&&['cartagena','cartagena de indias'].includes(parts[0])&&['colombia','co'].includes(parts.at(-1)??'')&&
    (parts.length===2||(parts.length===3&&['bolivar','departamento de bolivar','bolivar department'].includes(parts[1])));
}
export function coverMatchesDestination(cover:{cover_mode?:CoverMode|null;cover_destination?:string|null;destination:string}):boolean {
  return cover.cover_mode!=='automatic'||Boolean(cover.cover_destination&&normalizeDestination(cover.cover_destination)===normalizeDestination(cover.destination));
}
function distanceKm(aLat:number,aLon:number,bLat:number,bLon:number):number {
  const rad=Math.PI/180,lat=(bLat-aLat)*rad,lon=(bLon-aLon)*rad;
  const h=Math.sin(lat/2)**2+Math.cos(aLat*rad)*Math.cos(bLat*rad)*Math.sin(lon/2)**2;
  return 6371*2*Math.asin(Math.min(1,Math.sqrt(h)));
}
function titleCandidates(city:DestinationCity):string[] {
  const values=[city.name,`${city.name}, ${city.country}`,`${city.name} (${city.country})`];
  if(city.region&&cityTerm(city.region)){
    values.push(`${city.name}, ${city.region}`,`${city.name} (${city.region})`);
    const area=city.region.replace(/^(?:Department of|Departamento de|Province of|Provincia de|Region of)\s+/i,'').replace(/\s+(?:Department|Province|State|Region)$/i,'');
    values.push(`${city.name}, ${area}`,`${city.name} (${area})`);
  }
  return [...new Set(values.filter(value=>value.length<=160&&!/[\x00-\x1f\x7f:|\\/?#@]/.test(value)))];
}
export function cityWikiRequest(city:DestinationCity):URL {
  const url=new URL(WIKI);
  url.search=new URLSearchParams({action:'query',titles:titleCandidates(city).join('|'),redirects:'1',prop:'coordinates|pageprops|pageimages',coprimary:'primary',coprop:'type|name|dim|country|region|globe',piprop:'name',pilicense:'free',format:'json',formatversion:'2',origin:'*'}).toString();
  return url;
}
export function photographicFilename(name:unknown):name is string {
  return typeof name==='string'&&name.length>0&&name.length<=250&&/\.(?:jpe?g|png|webp)$/i.test(name)&&
    !/[\x00-\x1f\x7f|:#\\/]/.test(name)&&
    !/(?:^|[ _(-])(?:flag|flags|coat of arms|coat_of_arms|logo|logos|map|maps|locator|diagram|seal|emblem|symbol|sign|screenshot|chart)(?:$|[ _)\-.])/i.test(name);
}
export function verifiedCityPage(city:DestinationCity,data:unknown):{title:string;filename:string;wikidataId:string}|null {
  const rows=object(object(data)?.query)?.pages;
  if(!Array.isArray(rows))return null;
  const titles=new Set(titleCandidates(city).map(value=>normalizeDestination(value)));
  const matched: {title:string;filename:string;wikidataId:string;pageid:number}[]=[];
  for(const raw of rows.slice(0,12)){
    const page=object(raw);const props=object(page?.pageprops);const title=text(page?.title,160);const qid=text(props?.wikibase_item,30);
    if(!page||page.ns!==0||page.missing!==undefined||!title||!titles.has(normalizeDestination(title))||props?.disambiguation!==undefined||
      !qid||!/^Q\d+$/.test(qid)||!photographicFilename(page.pageimage)||typeof page.pageid!=='number')continue;
    const coords=page.coordinates;
    if(!Array.isArray(coords))continue;
    const correct=coords.some(value=>{
      const geo=object(value);
      if(!geo||geo.primary!==true||typeof geo.lat!=='number'||typeof geo.lon!=='number'||
        !Number.isFinite(geo.lat)||!Number.isFinite(geo.lon)||Math.abs(geo.lat)>90||Math.abs(geo.lon)>180)return false;
      if(geo.globe&&geo.globe!=='earth')return false;
      if(typeof geo.country==='string'&&geo.country.toUpperCase()!==city.countryCode)return false;
      // Require the city-like coordinate type (or a short description that
      // identifies a settlement) and corroborate the country when available.
      const kind=typeof geo.type==='string'?geo.type:'';
      const desc=typeof props?.['wikibase-shortdesc']==='string'?props['wikibase-shortdesc']:'';
      if(!/^(?:city|adm[1-4](?:st|nd|rd|th))$/.test(kind)&&!/\b(?:city|capital|town|municipality|metropolis|commune|municipal seat|county seat)\b/i.test(desc))return false;
      if(!geo.country&&!normalizeDestination(title).includes(normalizeDestination(city.country))&&!normalizeDestination(desc).includes(normalizeDestination(city.country)))return false;
      return distanceKm(city.latitude,city.longitude,geo.lat,geo.lon)<=12;
    });
    if(correct)matched.push({title,filename:page.pageimage,wikidataId:qid,pageid:page.pageid});
  }
  const unique=[...new Map(matched.map(page=>[page.pageid,page])).values()];
  return unique.length===1?{title:unique[0].title,filename:unique[0].filename,wikidataId:unique[0].wikidataId}:null;
}
export function commonsCityRequest(filename:string):URL|null {
  if(!photographicFilename(filename))return null;
  const url=new URL(COMMONS);
  url.search=new URLSearchParams({action:'query',prop:'imageinfo',titles:'File:'+filename,iiprop:'url|mime|extmetadata|size',iiurlwidth:'960',iiextmetadatafilter:'LicenseShortName|LicenseUrl|Artist|Attribution|Restrictions|ObjectName',format:'json',formatversion:'2',origin:'*'}).toString();
  return url;
}
function readable(value:unknown,max=300):string|null {
  if(typeof value!=='string'||value.length>3000)return null;
  const t=value.replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim();
  return t&&t.length<=max&&!/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(t)?t:null;
}
function officialUrl(value:unknown,hosts:string[]):URL|null {
  if(typeof value!=='string'||value.length>2048)return null;
  try{const url=new URL(value);if(url.protocol!=='https:'||!hosts.includes(url.hostname)||url.username||url.password||url.port)return null;url.search='';url.hash='';return url;}catch{return null;}
}
function normalizeFile(name:string):string {return normalizeDestination(name.replace(/_/g,' ').replace(/^file:/i,''));}
export function safeCoverAttribution(value:unknown):CoverAttribution|null {
  const v=object(value);if(!v)return null;
  const title=readable(v.title),artist=readable(v.artist),license=readable(v.license);
  const source=officialUrl(v.source,['commons.wikimedia.org']);
  if(!title||!artist||!license||!Object.hasOwn(COVER_LICENSES,license)||!source||!source.pathname.startsWith('/wiki/File:')||v.licenseUrl!==COVER_LICENSES[license])return null;
  return {title,artist,license,source:source.href,licenseUrl:COVER_LICENSES[license]};
}
export function licensedCityPhoto(filename:string,data:unknown):CoverCityImage|null {
  if(!photographicFilename(filename))return null;
  const pages=object(object(data)?.query)?.pages;
  if(!Array.isArray(pages)||pages.length!==1)return null;
  const page=object(pages[0]),infos=page?.imageinfo;
  if(!page||page.ns!==6||page.missing!==undefined||typeof page.title!=='string'||normalizeFile(page.title)!==normalizeFile(filename)||!Array.isArray(infos))return null;
  const info=object(infos[0]),meta=object(info?.extmetadata);
  if(!info||!meta||!['image/jpeg','image/png','image/webp'].includes(String(info.mime)))return null;
  const value=(key:string)=>object(meta[key])?.value;
  const title=readable(page.title),artist=readable(value('Attribution'))||readable(value('Artist')),license=readable(value('LicenseShortName'));
  const objectName=readable(value('ObjectName'));
  if(!title||!artist||!license||!Object.hasOwn(COVER_LICENSES,license)||readable(value('Restrictions'))||
     (objectName&&/(?:^|\b)(?:flag|coat of arms|map|locator|logo|seal|emblem|diagram)(?:$|\b)/i.test(objectName)))return null;
  if(license!=='Public domain'){
    // Older Commons records sometimes contain the historical HTTP license link.
    // Normalize only the exact official Creative Commons host before comparing;
    // the app links to HTTPS and never fetches the HTTP metadata URL.
    const rawLicense=value('LicenseUrl');
    const licenseLink=typeof rawLicense==='string'?rawLicense.replace(/^http:\/\/creativecommons\.org\//,'https://creativecommons.org/'):rawLicense;
    const licensed=officialUrl(licenseLink,['creativecommons.org']);
    if(!licensed||licensed.href.replace(/\/$/,'')!==COVER_LICENSES[license].replace(/\/$/,''))return null;
  }
  const source=officialUrl(info.descriptionurl,['commons.wikimedia.org']);
  const image=officialUrl(info.thumburl??info.url,['upload.wikimedia.org','thumb.wikimedia.org']);
  if(!source||!image)return null;
  try{
    if(!source.pathname.startsWith('/wiki/File:')||normalizeFile(decodeURIComponent(source.pathname.slice('/wiki/'.length)))!==normalizeFile(filename))return null;
    const path=decodeURIComponent(image.pathname);
    const parts=path.split('/');
    if(!/^\/wikipedia\/commons\/(?:thumb\/)?[a-f0-9]\/[a-f0-9]{2}\//i.test(path))return null;
    const actual=parts[path.includes('/commons/thumb/')?6:5];
    if(!actual||normalizeFile(actual)!==normalizeFile(filename))return null;
  }catch{return null;}
  const w=Number(info.thumbwidth??info.width),h=Number(info.thumbheight??info.height);
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<640||h<300||w/h<.7||w/h>4||w*h>16_000_000)return null;
  const attribution=safeCoverAttribution({title:title.replace(/^File:/,''),artist,license,source:source.href,licenseUrl:COVER_LICENSES[license]});
  return attribution?{url:image.href,attribution}:null;
}
export function validTripCoverPath(path:unknown,tripId:string,ownerId:string):path is string {
  return typeof path==='string'&&path.startsWith(`${tripId}/${ownerId}/`)&&/^cover-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/i.test(path.split('/').at(-1)??'')&&path.split('/').length===3;
}
