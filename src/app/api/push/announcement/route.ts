import {NextRequest,NextResponse} from 'next/server';
import {cookies} from 'next/headers';
import {createServerClient,type CookieOptions} from '@supabase/ssr';
import webpush from 'web-push';
import {UUID,genericAnnouncementPayload,safePushDestination} from '@/lib/push-notifications';

export const runtime='nodejs';
export const maxDuration=30;
const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:NextRequest){
  const origin=request.headers.get('origin');
  if((origin&&origin!==request.nextUrl.origin)||!/^application\/json\b/i.test(request.headers.get('content-type')??''))return json({error:'Invalid request'},400);
  const reader=request.body?.getReader();
  if(!reader)return json({error:'Missing request'},400);
  let text='',bytes=0;const decoder=new TextDecoder();
  try{
    while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>512){await reader.cancel();return json({error:'Request too large'},400);}text+=decoder.decode(value,{stream:true});}
    text+=decoder.decode();
  }catch{return json({error:'Invalid request'},400);}
  let data:{tripId?:unknown;messageId?:unknown};
  try{data=JSON.parse(text);}catch{return json({error:'Invalid request'},400);}
  const {tripId,messageId}=data??{};
  if(typeof tripId!=='string'||typeof messageId!=='string'||!UUID.test(tripId)||!UUID.test(messageId))return json({error:'Invalid request'},400);
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY??process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const publicKey=process.env.NEXT_PUBLIC_ROAM_VAPID_KEY,privateKey=process.env.ROAM_VAPID_PRIVATE_KEY,dispatchKey=process.env.ROAM_PUSH_DISPATCH_KEY;
  if(!url||!key||!publicKey||!privateKey||!dispatchKey)return json({configured:false});
  try{
    const jar=await cookies();
    const client=createServerClient(url,key,{cookies:{getAll:()=>jar.getAll(),setAll:(values:{name:string;value:string;options:CookieOptions}[])=>values.forEach(({name,value,options})=>jar.set(name,value,options))}});
    const {data:auth,error:authError}=await client.auth.getUser();
    if(authError||!auth.user)return json({error:'Sign in first'},401);
    const {data:destinations,error}=await client.rpc('claim_roam_announcement_push',{p_trip:tripId,p_message:messageId,p_dispatch_key:dispatchKey});
    if(error)return json({error:'Push dispatch not authorized'},403);
    const payload=JSON.stringify(genericAnnouncementPayload(tripId));
    const list=Array.isArray(destinations)?destinations.slice(0,100).map(safePushDestination).filter(d=>d!==null):[];
    let accepted=0,failed=0;
    // Bounded concurrency, no body/endpoint logging or arbitrary network targets.
    for(let i=0;i<list.length;i+=20){
      await Promise.all(list.slice(i,i+20).map(async d=>{
        try{
          await webpush.sendNotification({endpoint:d.endpoint,keys:{p256dh:d.p256dh,auth:d.auth_key}},payload,{
            vapidDetails:{subject:'https://roam-travel-git-feat-roam-foundation-david-personal5.vercel.app',publicKey,privateKey},
            TTL:300,urgency:'normal',timeout:3500,contentEncoding:'aes128gcm'
          });accepted++;
        }catch{failed++;}
      }));
    }
    return json({accepted,failed});
  }catch{return json({error:'Could not dispatch notification'},500);}
}
