/** Deterministic extraction from traveler-supplied itinerary text. Never
 * return passenger names, ticket numbers, URLs or arbitrary document text. */
export type ImportedFlight = {
  airline?:string; flightNumber?:string; origin?:string; destination?:string;
  departureDate?:string; departureTime?:string; arrivalDate?:string; arrivalTime?:string;
  departureTerminal?:string; arrivalTerminal?:string; departureGate?:string; arrivalGate?:string;
  confirmationCode?:string;
};
const monthNames='January February March April May June July August September October November December'.split(' ');
const monthPattern=monthNames.map(m=>m.slice(0,3)+'(?:'+m.slice(3)+')?').join('|');
function single<T>(values:T[]):T|undefined {const unique=[...new Set(values)];return unique.length===1?unique[0]:undefined;}
function dateIn(value:string):string|undefined{
  const found:string[]=[];
  function add(y:number,m:number,d:number){const date=new Date(Date.UTC(y,m-1,d));if(y>=1900&&y<=2200&&date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d)found.push(date.toISOString().slice(0,10));}
  for(const x of value.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g))add(+x[1],+x[2],+x[3]);
  for(const x of value.matchAll(new RegExp('\\b('+monthPattern+')\\.?\\s+(\\d{1,2})(?:,)?\\s+(\\d{4})\\b','gi')))add(+x[3],monthNames.findIndex(m=>m.slice(0,3).toLowerCase()===x[1].slice(0,3).toLowerCase())+1,+x[2]);
  for(const x of value.matchAll(new RegExp('\\b(\\d{1,2})\\s+('+monthPattern+')\\.?\\s+(\\d{4})\\b','gi')))add(+x[3],monthNames.findIndex(m=>m.slice(0,3).toLowerCase()===x[2].slice(0,3).toLowerCase())+1,+x[1]);
  return single(found);
}
function timeIn(value:string):string|undefined{
  const found:string[]=[];
  for(const x of value.matchAll(/\b(\d{1,2}):(\d{2})(?:\s*([AP])\.?M\.?)?(?!\w)/gi)){
    let h=+x[1];const m=+x[2];
    if(x[3]){if(h<1||h>12)continue;h=h%12+(x[3].toUpperCase()==='P'?12:0);}
    else if(x[1].length!==2)continue; // unmarked 9:00 could be AM/PM
    if(h<24&&m<60)found.push(String(h).padStart(2,'0')+':'+x[2]);
  }
  return single(found);
}
function airportIn(value:string):string|undefined{
  const parenthesized=[...value.matchAll(/\(([A-Z]{3})\)/g)].map(x=>x[1]);
  if(parenthesized.length)return single(parenthesized);
  const m=/^([A-Z]{3})(?:$|\s+(?:[A-Z][a-z]|\d|[-–]))/.exec(value.trim());
  return m?.[1];
}
const designator='(?:[A-Z]{2,3}|[0-9][A-Z]|[A-Z][0-9])\\s*\\d{1,4}[A-Z]?';
const header=new RegExp('^(?:(?:Flight(?: number| no\\.)?|Segment \\d+\\s*[-:]?)\\s*[:#]?\\s*)?('+designator+')(?:\\s*(?:[|·–—]| - )\\s*([A-Za-z][A-Za-z .&-]{1,79}))?$','i');
const namedHeader=new RegExp('^([A-Za-z][A-Za-z .&-]{1,79}?)\\s+('+designator+')$','i');
function flightHeader(line:string):{flightNumber:string;airline?:string}|undefined{
  const h=header.exec(line),n=namedHeader.exec(line);
  if(h)return {flightNumber:h[1].replace(/\s/g,'').toUpperCase(),...(h[2]?{airline:h[2]}:{})};
  if(n&&/\b(?:airlines?|airways|air|aviation)\b/i.test(n[1]))return {flightNumber:n[2].replace(/\s/g,'').toUpperCase(),airline:n[1]};
}
const stop=/^(?:passenger|traveler|ticket|e-ticket|seat|baggage|fare|price|payment|boarding|booking|confirmation|reservation|record locator|pnr|email|contact|operated by|flight|segment)\b/i;
const side=/^(?:(departure|depart(?:s|ing)?|from|arrival|arriv(?:e|es|ing)|to)\b)\s*[:–-]?\s*(.*)$/i;
function locationLabel(raw:string):string|undefined{
  const m=/^(?:terminal\s+|gate\s+)?([A-Z0-9]{1,6}(?:[- ][A-Z0-9]{1,4})?)$/i.exec(raw.trim());
  return m&&!/^(?:TBD|TBA|N\/?A|NONE|UNKNOWN)$/i.test(m[1])?m[1].toUpperCase():undefined;
}
export function parseFlightImport(input:string):ImportedFlight[]{
  const lines=input.slice(0,100000).normalize('NFKC').split(/\r?\n/).map(l=>l.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim()).filter(Boolean);
  const codes:string[]=[];
  for(const line of lines){const m=/^(?:Booking (?:reference|code)|Confirmation (?:number|code)|Record locator|PNR)\s*[:#]?\s+([A-Z0-9-]{3,20})$/i.exec(line);if(m)codes.push(m[1].toUpperCase());}
  const code=single(codes);
  const blocks:{header?:{flightNumber:string;airline?:string};lines:string[]}[]=[];
  let block:{header?:{flightNumber:string;airline?:string};lines:string[]}={lines:[]};
  let skipNext=false;
  for(const line of lines){
    if(skipNext){skipNext=false;continue;}
    if(/^(?:Passenger(?: name)?|Traveler(?: name)?|Ticket(?: number)?|E-ticket(?: number)?|Booking (?:reference|code)|Confirmation (?:number|code)|Record locator|PNR|Email|Contact|Seat)\s*:?$/i.test(line)){skipNext=true;continue;}
    const h=flightHeader(line);
    if(h){if(block.header)blocks.push(block);block={header:h,lines:[]};}
    else block.lines.push(line);
  }
  if(block.header||block.lines.length)blocks.push(block);
  const results:ImportedFlight[]=[];
  for(const b of blocks.slice(0,30)){
    const values:Partial<Record<keyof ImportedFlight,string[]>>={};
    const set=(key:keyof ImportedFlight,value?:string)=>{if(value)(values[key]??=[]).push(value);};
    set('flightNumber',b.header?.flightNumber);set('airline',b.header?.airline);
    let current:'departure'|'arrival'|undefined;
    function read(which:'departure'|'arrival',line:string){
      const airportKey=which==='departure'?'origin':'destination';
      const field=/^(airport(?: code)?|date|time|terminal|gate)\s*[:–-]?\s*(.*)$/i.exec(line);
      if(field){
        const fieldName=field[1].toLowerCase(),content=field[2];
        if(fieldName.startsWith('airport'))set(airportKey,airportIn(content));
        else if(fieldName==='terminal')set(`${which}Terminal`,locationLabel(content));
        else if(fieldName==='gate')set(`${which}Gate`,locationLabel(content));
        else if(fieldName==='date')set(`${which}Date`,dateIn(content));
        else set(`${which}Time`,timeIn(content));
        return;
      }
      // Explicit station line or a local date/time line within its side.
      set(airportKey,airportIn(line));set(`${which}Date`,dateIn(line));set(`${which}Time`,timeIn(line));
      const terminal=/\bTerminal[: ]+([A-Z0-9]{1,6})\b/i.exec(line);
      const gate=/\bGate[: ]+([A-Z0-9]{1,6})\b/i.exec(line);
      if(terminal)set(`${which}Terminal`,locationLabel(terminal[1]));
      if(gate)set(`${which}Gate`,locationLabel(gate[1]));
    }
    for(const line of b.lines){
      const airline=/^Airline\s*:\s*([A-Za-z][A-Za-z .&'-]{1,79})$/i.exec(line);
      if(airline){set('airline',airline[1]);continue;}
      const route=/^([A-Z]{3})\s*(?:→|->|–|—| to )\s*([A-Z]{3})$/.exec(line);
      if(route){set('origin',route[1]);set('destination',route[2]);current=undefined;continue;}
      if(/^(?:departure|depart|from)\b.*\b(?:arrival|arrive|to)\b/i.test(line)){current=undefined;continue;}
      const s=side.exec(line);
      if(s){current=/^(?:depart|from)/i.test(s[1])?'departure':'arrival';read(current,s[2]);continue;}
      if(stop.test(line)){current=undefined;continue;}
      if(current)read(current,line);
    }
    const result:ImportedFlight={};
    for(const [key,list] of Object.entries(values)) {const val=single(list);if(val)result[key as keyof ImportedFlight]=val;}
    if((result.flightNumber&&(result.origin||result.destination||result.airline))||(result.origin&&result.destination)){
      if(code)result.confirmationCode=code;
      results.push(result);
    }
  }
  // Exact repeated segments from the same screenshot or itinerary are one
  // candidate. Different dates/routes remain separate, never merged.
  return [...new Map(results.map(r=>[JSON.stringify(r),r])).values()];
}
