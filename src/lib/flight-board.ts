/** Structured, user-entered flight board. Dates/times are local to the listed
 * airport; no live tracking, timezone conversion, passenger lookups or bookings. */
export type FlightDirection = 'arrival'|'departure';
export interface TripFlight {
  id:string; trip_id:string; traveler_id:string; direction:FlightDirection;
  airline:string; flight_number:string; origin_iata:string; destination_iata:string;
  departure_date:string; departure_time:string; arrival_date:string; arrival_time:string;
  terminal:string|null; departure_terminal?:string|null; arrival_terminal?:string|null; departure_gate?:string|null; arrival_gate?:string|null; share_with_group:boolean; created_at:string; updated_at:string;
}
export interface FlightPerson { user_id:string; display_name:string }
export interface FlightDraft {
  id:string; direction:FlightDirection; airline:string; flightNumber:string;
  origin:string; destination:string; departureDate:string; departureTime:string;
  arrivalDate:string; arrivalTime:string; terminal:string; departureTerminal?:string; arrivalTerminal?:string; departureGate?:string; arrivalGate?:string; share:boolean;
  confirmationCode:string;
}
export const PICKUP_WINDOW_MINUTES=90;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validFlightDate(raw:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(raw))return false;
  const [year,month,day]=raw.split('-').map(Number);
  if(year<1900||year>2200||month<1||month>12||day<1||day>31)return false;
  const date=new Date(Date.UTC(year,month-1,day));
  return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day;
}
/** Accept 24-hour HH:mm with optional server-rendered :00 seconds only. */
export function flightMinute(raw:string):number|null{
  const match=/^(\d{2}):(\d{2})(?::00(?:\.0+)?)?$/.exec(raw);
  if(!match)return null;
  const h=Number(match[1]),m=Number(match[2]);
  return h>=0&&h<=23&&m>=0&&m<=59?h*60+m:null;
}
export function localFlightTime(raw:string):string{
  const minutes=flightMinute(raw);
  if(minutes===null)return '';
  const hour=Math.floor(minutes/60),minute=minutes%60;
  return (hour%12||12)+':'+String(minute).padStart(2,'0')+(hour>=12?' PM':' AM');
}
export function localFlightDate(raw:string):string{
  if(!validFlightDate(raw))return '';
  return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',weekday:'short',timeZone:'UTC'}).format(new Date(raw+'T12:00:00Z'));
}
function cleanLabel(raw:string,max:number,label:string,optional=false):string{
  const value=raw.trim().replace(/\s+/g,' ');
  if((!optional&&!value)||[...value].length>max||/[<>@\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(value))throw new Error('Enter a valid '+label+'.');
  return value;
}
export function safeFlightName(raw:string):string {
  try{return cleanLabel(raw,60,'display name');}catch{return '';}
}
export function validateFlightDraft(raw:FlightDraft):FlightDraft{
  if(!UUID.test(raw.id)||!['arrival','departure'].includes(raw.direction)||typeof raw.share!=='boolean')throw new Error('Invalid flight.');
  const airline=cleanLabel(raw.airline,80,'airline');
  const flightNumber=raw.flightNumber.toUpperCase().replace(/\s+/g,'');
  // Airline designator + number, e.g. AA123, 3K123 or UAL1234.
  if(!/^(?=[A-Z0-9]{2,3}\d)[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(flightNumber)||!/^[A-Z0-9]{0,2}[A-Z]/.test(flightNumber))throw new Error('Enter a flight number such as AA123.');
  const origin=raw.origin.trim().toUpperCase(),destination=raw.destination.trim().toUpperCase();
  if(!/^[A-Z]{3}$/.test(origin)||!/^[A-Z]{3}$/.test(destination)||origin===destination)throw new Error('Enter two different three-letter airport codes, such as DFW and CTG.');
  if(!validFlightDate(raw.departureDate)||!validFlightDate(raw.arrivalDate)||flightMinute(raw.departureTime)===null||flightMinute(raw.arrivalTime)===null)throw new Error('Enter both valid local departure and arrival dates and times.');
  // Do not compare these timestamps directly: a local arrival may fall on an
  // earlier date than its local departure when crossing the date line.
  const terminal=cleanLabel(raw.terminal,30,'terminal',true);
  const airportDetails={departureTerminal:cleanLabel(raw.departureTerminal??'',30,'departure terminal',true),arrivalTerminal:cleanLabel(raw.arrivalTerminal??'',30,'arrival terminal',true),departureGate:cleanLabel(raw.departureGate??'',30,'departure gate',true),arrivalGate:cleanLabel(raw.arrivalGate??'',30,'arrival gate',true)};
  const confirmationCode=raw.confirmationCode.trim().toUpperCase();
  if(confirmationCode&&!/^[A-Z0-9-]{3,20}$/.test(confirmationCode))throw new Error('Enter a valid private booking code (3–20 letters, numbers or hyphens).');
  return {...raw,...airportDetails,airline,flightNumber,origin,destination,departureTime:raw.departureTime.slice(0,5),arrivalTime:raw.arrivalTime.slice(0,5),terminal,confirmationCode};
}

export interface FlightDayGroup {direction:FlightDirection; airport:string; date:string; flights:TripFlight[]}
export interface PickupGroup {airport:string;date:string;firstTime:string;lastTime:string; flights:TripFlight[]; travelerCount:number}
export function flightEvent(flight:TripFlight){
  return flight.direction==='arrival'?{airport:flight.destination_iata,date:flight.arrival_date,time:flight.arrival_time}:
    {airport:flight.origin_iata,date:flight.departure_date,time:flight.departure_time};
}
/** Sort relevant local event times within each airport/date, stable by id. */
export function groupFlightBoard(flights:readonly TripFlight[]):FlightDayGroup[]{
  const groups=new Map<string,FlightDayGroup>();
  const seen=new Set<string>();
  for(const flight of flights){
    if(seen.has(flight.id))continue;
    seen.add(flight.id);
    const event=flightEvent(flight);
    if(!/^[A-Z]{3}$/.test(event.airport)||!validFlightDate(event.date)||flightMinute(event.time)===null||!['arrival','departure'].includes(flight.direction))continue;
    const key=JSON.stringify([flight.direction,event.airport,event.date]);
    let group=groups.get(key);
    if(!group){group={direction:flight.direction,airport:event.airport,date:event.date,flights:[]};groups.set(key,group);}
    group.flights.push(flight);
  }
  return [...groups.values()].map(group=>({...group,flights:group.flights.sort((a,b)=>
    flightMinute(flightEvent(a).time)!-flightMinute(flightEvent(b).time)!||a.id.localeCompare(b.id))}))
    .sort((a,b)=>(a.direction==='arrival'?0:1)-(b.direction==='arrival'?0:1)||a.date.localeCompare(b.date)||a.airport.localeCompare(b.airport));
}
/** Suggest non-overlapping pickup windows. Window span (first-to-last) cannot
 * exceed 90 minutes: chaining near-neighbors must not widen it indefinitely.
 * Only flights explicitly shared by distinct travelers qualify. Never use
 * a private arrival even when the board viewer can see their own record. */
export function suggestPickupGroups(flights:readonly TripFlight[],windowMinutes=PICKUP_WINDOW_MINUTES):PickupGroup[]{
  if(!Number.isFinite(windowMinutes)||windowMinutes<0||windowMinutes>24*60)throw new Error('Invalid pickup window.');
  const groups=groupFlightBoard(flights.filter(f=>f.share_with_group&&f.direction==='arrival'));
  const result:PickupGroup[]=[];
  for(const group of groups){
    let cursor=0;
    while(cursor<group.flights.length){
      const first=group.flights[cursor];
      const start=flightMinute(first.arrival_time)!;
      let end=cursor+1;
      while(end<group.flights.length&&flightMinute(group.flights[end].arrival_time)!-start<=windowMinutes)end++;
      const candidates=group.flights.slice(cursor,end);
      // A duplicate/connecting record from one traveler is not another pickup
      // passenger. Keep their earliest flight in this window.
      const selected=[...new Map<string,TripFlight>(candidates.map(f=>[f.traveler_id,f] as const).reverse()).values()]
        .sort((a,b)=>flightMinute(a.arrival_time)!-flightMinute(b.arrival_time)!||a.id.localeCompare(b.id));
      if(selected.length>1){
        result.push({airport:group.airport,date:group.date,firstTime:selected[0].arrival_time,lastTime:selected[selected.length-1].arrival_time,flights:selected,travelerCount:selected.length});
        cursor=end;
      }else cursor++;
    }
  }
  return result;
}
