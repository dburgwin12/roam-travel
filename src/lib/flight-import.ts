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

/** Airline e-ticket cards often print a route heading, a date, then a
 * two-column departure/arrival schedule with the flight number between
 * the columns. Require the complete compact card, not an isolated code. */
const cityRoute=/^[\p{L}][\p{L}\p{M}\p{N} .'’,-]{0,80}\s+\(([A-Z]{3})\)\s*(?:[-–—→]|->|\bto\b)\s*[\p{L}][\p{L}\p{M}\p{N} .'’,-]{0,80}\s+\(([A-Z]{3})\)$/u;
const tableStop=/^(?:refund|cancellation|change|baggage|fare rules|passenger|traveler|ticket number|payment|reservation code|booking reference|confirmation|record locator|pnr|contact|email|<parsed text for page)\b/i;
const carrierNames:Record<string,string>={
  TK:'Turkish Airlines',AA:'American Airlines',DL:'Delta Air Lines',UA:'United Airlines',
  LH:'Lufthansa',BA:'British Airways',AF:'Air France',KL:'KLM',AC:'Air Canada',
  QR:'Qatar Airways',EK:'Emirates',IB:'Iberia',WN:'Southwest Airlines',
  B6:'JetBlue',AS:'Alaska Airlines',SQ:'Singapore Airlines',NH:'ANA',JL:'Japan Airlines',
};
function addDays(date:string,days:number):string{
  const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);
}
function tableFlights(lines:string[]):ImportedFlight[]{
  const results:ImportedFlight[]=[];
  for(let i=0;i<lines.length&&results.length<30;i++){
    const route=cityRoute.exec(lines[i]);if(!route||route[1]===route[2])continue;
    const [,origin,destination]=route;
    // The date belongs to this card only when it is printed immediately
    // after the route. Do not borrow a date from an email header or another leg.
    const date=dateIn(lines[i+1]??'');if(!date)continue;
    const rows:string[]=[];
    for(let j=i+2;j<Math.min(lines.length,i+12);j++){
      if(cityRoute.test(lines[j])||tableStop.test(lines[j]))break;
      rows.push(lines[j]);
    }
    // Both route codes must be repeated in the table in the same visible
    // departure/arrival order: neither a date header nor an arbitrary PNR suffices.
    const table=rows.join('\n'), originAt=table.search(new RegExp('\\b'+origin+'\\b')), destinationAt=table.search(new RegExp('\\b'+destination+'\\b'));
    if(originAt<0||destinationAt<=originAt)continue;
    const hasCardLabels=/\b(?:direct flight|nonstop|non-stop|journey duration|flight duration)\b/i.test(table)
      ||/\b(?:depart(?:ure|s)?|from)\b[\s\S]*\b(?:arriv(?:al|es)?|to)\b/i.test(table);
    if(!hasCardLabels)continue;
    const scheduleRows=rows.filter(row=>!/\b(?:terminal|gate|boarding|duration|flight number)\b/i.test(row)||/\b\d{1,2}:\d{2}\b/.test(row));
    const times=[...scheduleRows.join('\n').matchAll(/\b\d{1,2}:\d{2}(?:\s*[AP]\.?M\.?)?(?!\w)/gi)]
      .map(match=>timeIn(match[0])).filter((x):x is string=>Boolean(x));
    if(times.length!==2)continue;
    // Do not count unrelated codes printed on PNR/ticket/seat rows. A
    // compact flight number must be the sole designator inside the card.
    const numberRows=rows.filter(row=>!/^\s*(?:terminal|gate|boarding|seat|reference|pnr|confirmation|ticket|departure terminal|arrival terminal|departure gate|arrival gate)\b/i.test(row));
    const number=single([...numberRows.join('\n').replace(/\b\d{1,2}:\d{2}(?:\s*[AP]\.?M\.?)?(?!\w)/gi,' ').matchAll(/(?<![\w-])(?:[A-Z]{2}|[A-Z][0-9]|[0-9][A-Z])[ \t]*\d{1,4}[A-Z]?(?![\w-])/g)]
      .map(m=>m[0].replace(/\s/g,'')));
    if(!number)continue;
    const airline=carrierNames[number.slice(0,2)];
    // A ticket issuer can differ from an operating carrier. Only label this
    // marketing carrier if its name also appears explicitly in the document.
    const issuer=airline&&lines.slice(0,80).some(line=>new RegExp('(?:^|[^A-Za-z])'+airline+'(?:$|[^A-Za-z])','i').test(line));
    const nextDay=/\bnext\s+day\b/i.test(table)||/\b(?:\d{1,2}:\d{2})(?:\s*[AP]M)?\s+next\b[^\n]*\n[^\n]*\bday\b/i.test(table);
    const offset=single([...table.matchAll(/(?:\b(?:arrival|arrives?)\s*[:–-]?\s*|\b\d{1,2}:\d{2}(?:\s*[AP]M)?\s*)\+\s*([1-2])(?:\s*days?)?(?!\d)/gi)].map(m=>Number(m[1])));
    const explicitArrival=single(rows.filter(row=>/^(?:arrival date|arrives?)\b/i.test(row)).map(dateIn).filter((d):d is string=>Boolean(d)));
    const dayOffset=nextDay?(offset&&offset!==1?undefined:1):offset;
    const relativeArrival=dayOffset?addDays(date,dayOffset):undefined;
    // The Turkish Airlines ticket-details card explicitly labels next-day
    // arrivals; an otherwise complete Direct flight/Journey duration card
    // on the same issuer template has a same-day arrival by default.
    const sameDay=/\bsame\s+day\b/i.test(table)||
      (number.startsWith('TK')&&issuer&&/\bdirect flight\b/i.test(table)&&/\bjourney duration\b/i.test(table)&&!/\bnext\b|\+\s*[1-9]|\bday\b/i.test(table));
    const arrival=explicitArrival&&relativeArrival&&explicitArrival!==relativeArrival?undefined:
      explicitArrival??relativeArrival??(sameDay?date:undefined);
    const details:ImportedFlight={flightNumber:number,...(issuer?{airline}:{}),origin,destination,departureDate:date,departureTime:times[0],arrivalTime:times[1],...(arrival?{arrivalDate:arrival}:{})};
    // A terminal/gate in the same row cannot safely be attributed by
    // position after text flattening. Accept only side-qualified labels.
    for(const [side,key] of [['departure','Terminal'],['arrival','Terminal'],['departure','Gate'],['arrival','Gate']] as const){
      const value=single(rows.map(row=>new RegExp('^'+side+' '+key+'[: ]+(.+)$','i').exec(row)?.[1]).filter((raw):raw is string=>Boolean(raw)).map(locationLabel).filter((v):v is string=>Boolean(v)));
      if(value)details[`${side}${key}`]=value;
    }
    results.push(details);
  }
  return results;
}

export function parseFlightImport(input:string):ImportedFlight[]{
  const lines=input.slice(0,100000).normalize('NFKC').split(/\r?\n/).map(l=>l.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim()).filter(Boolean);
  const cards=tableFlights(lines);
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
  const combined=[...cards,...results.filter(r=>!cards.some(c=>c.flightNumber===r.flightNumber&&(!r.origin||c.origin===r.origin)&&(!r.destination||c.destination===r.destination)&&(!r.departureDate||c.departureDate===r.departureDate)))];
  return [...new Map(combined.map(r=>[JSON.stringify(r),r])).values()];
}
