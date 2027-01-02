export interface ActivityAttendee {user_id:string;display_name:string}
export interface ActivityScheduleData {
  id:string; status:string; scheduled_date:string|null; scheduled_start_time?:string|null; scheduled_end_time?:string|null;
  experience_votes?: {user_id:string;choice:string}[];
}
const timePattern=/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/;
export function normalizeActivitySchedule(city?:string|null,date?:string|null,start?:string|null,end?:string|null){
  const normalizedCity=city?.trim()||null;
  if(normalizedCity&&normalizedCity.length>200)throw new Error('Enter a city under 200 characters.');
  if((start||end)&&!date)throw new Error('Choose the activity date before adding times.');
  if(end&&!start)throw new Error('Add a start time before adding an end time.');
  if(start&&!timePattern.test(start)||end&&!timePattern.test(end))throw new Error('Choose valid local times.');
  const startTime=start?.slice(0,5)||null,endTime=end?.slice(0,5)||null;
  if(startTime&&endTime&&endTime<startTime)throw new Error('End time cannot be before the start. For overnight plans, add a separate next-day event.');
  return {city:normalizedCity,scheduled_start_time:startTime,scheduled_end_time:endTime};
}
export function activityTimeLabel(time?:string|null):string{
  if(!time||!timePattern.test(time))return '';
  const [hour,minute]=time.slice(0,5).split(':').map(Number);
  return (hour%12||12)+':'+String(minute).padStart(2,'0')+(hour>=12?' PM':' AM');
}
export function activityAttendees(item:ActivityScheduleData,roster:readonly ActivityAttendee[],choice:'yes'|'maybe'|'no'){
  const voted=new Set(item.experience_votes?.filter(v=>v.choice===choice).map(v=>v.user_id)??[]);
  return roster.filter(p=>voted.has(p.user_id));
}
export function groupActivities<T extends ActivityScheduleData>(items:readonly T[],travelerId?:string){
  const groups=new Map<string,T[]>();
  const sorted=items.filter(item=>item.status!=='rejected'&&(!travelerId||item.experience_votes?.some(v=>v.user_id===travelerId&&(v.choice==='yes'||v.choice==='maybe')))).sort((a,b)=>(a.scheduled_date??'9999-12-31').localeCompare(b.scheduled_date??'9999-12-31')||(a.scheduled_start_time??'99:99').localeCompare(b.scheduled_start_time??'99:99')||a.id.localeCompare(b.id));
  for(const item of sorted){const key=item.scheduled_date??'';const list=groups.get(key)??[];list.push(item);groups.set(key,list);}
  return [...groups].map(([date,activities])=>({date:date||null,activities}));
}
export function attendeeName(person:ActivityAttendee,userId:string){
  const name=person.display_name.trim();
  return (name&&!name.includes('@')?name:(person.user_id===userId?'You':'Traveler '+person.user_id.slice(0,6)))+(person.user_id===userId&&name&&!name.includes('@')?' (you)':'');
}
