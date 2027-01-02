export interface TripCityStop {
  id: string;
  city: string;
  start_date: string | null;
  end_date: string | null;
}

export const MAX_CITY_STOPS = 20;
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && value.slice(0,4)!=='0000' && Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const isId = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export function normalizeCityStops(stops: readonly TripCityStop[]): TripCityStop[] {
  if(stops.length>MAX_CITY_STOPS) throw new Error('Add no more than '+MAX_CITY_STOPS+' city stops.');
  const seen=new Set<string>();
  return stops.map((stop,index)=>{
    const city=stop.city.trim(), start=stop.start_date||null, end=stop.end_date||null;
    if(!city||city.length>200)throw new Error('Enter a city for stop '+(index+1)+' (up to 200 characters).');
    if(!isId(stop.id)||seen.has(stop.id.toLowerCase()))throw new Error('Each city stop needs a unique identifier.');
    seen.add(stop.id.toLowerCase());
    if((start&&!isDate(start))||(end&&!isDate(end)))throw new Error('Enter valid dates for '+city+'.');
    if(start&&end&&end<start)throw new Error('Departure must be on or after arrival for '+city+'.');
    return {id:stop.id,city,start_date:start,end_date:end};
  });
}

export function moveCityStop(stops: readonly TripCityStop[], index: number, direction: -1|1): TripCityStop[] {
  const target=index+direction;
  if(index<0||index>=stops.length||target<0||target>=stops.length)return [...stops];
  const next=[...stops];
  [next[index],next[target]]=[next[target],next[index]];
  return next;
}

/** Legacy trips simply have no defined route; never invent a stop. */
export function cityRouteLabel(stops: readonly TripCityStop[] | null | undefined): string {
  return stops?.map(stop=>stop.city.split(',')[0].trim()).filter(Boolean).join(' → ') ?? '';
}

export function chronologicalStays<T extends {id:string;status:string;check_in:string|null;check_out:string|null}>(stays: readonly T[]): T[] {
  const rank:Record<string,number>={confirmed:0,suggested:1,rejected:2};
  return [...stays].sort((a,b)=>(rank[a.status]??3)-(rank[b.status]??3)||(a.check_in??'9999-12-31').localeCompare(b.check_in??'9999-12-31')||(a.check_out??'9999-12-31').localeCompare(b.check_out??'9999-12-31')||a.id.localeCompare(b.id));
}
