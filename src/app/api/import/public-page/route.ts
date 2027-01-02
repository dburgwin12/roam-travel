import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { lookup } from 'node:dns/promises';
import { request, type RequestOptions } from 'node:https';
import { publicPageProvider, parsePublicActivityPage, type PublicPageTarget } from '@/lib/public-page-provider';
import { isPublicTripcomAddress } from '@/lib/tripcom-import';

export const runtime = 'nodejs';
export const maxDuration = 15;
const MAX_BODY_BYTES=1024;
const MAX_HTML_BYTES=1_200_000;
const TIMEOUT_MS=7500;
const headers={'Cache-Control':'no-store'};
type Failure={ok:false;code:string;upstreamStatus?:number};
type FetchResult={ok:true;html:string}|Failure;

function failure(code:string,upstreamStatus?:number):Failure{return {ok:false,code,...(upstreamStatus?{upstreamStatus}:{})};}
function error(message:string,status:number){return NextResponse.json({error:message},{status,headers});}

async function boundedBody(request:NextRequest):Promise<unknown>{
  if(!request.body||Number(request.headers.get('content-length')||0)>MAX_BODY_BYTES)return null;
  const reader=request.body.getReader(), decoder=new TextDecoder();
  let bytes=0, text='';
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      bytes+=value.byteLength;if(bytes>MAX_BODY_BYTES){await reader.cancel();return null;}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  }catch{return null;}
}

async function fetchPage(target:PublicPageTarget):Promise<FetchResult>{
  // The only possible destination is a literal registered hostname and page
  // path. Check every resolved IPv4, pin the actual socket, retain TLS name
  // validation, never send cookies/auth/referrers, and never follow redirects.
  if(publicPageProvider(target.url)?.host!==target.host||publicPageProvider(target.url)?.path!==target.path)return failure('invalid_url');
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),TIMEOUT_MS);
  try{
    const addresses=await Promise.race([
      lookup(target.host,{family:4,all:true}),
      new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new Error('timeout')),{once:true})),
    ]);
    if(controller.signal.aborted)return failure('timeout');
    if(!addresses.length||addresses.some(a=>a.family!==4||!isPublicTripcomAddress(a.address)))return failure('dns_rejected');
    const pinned=addresses[0].address;
    return await new Promise<FetchResult>(resolve=>{
      const options:RequestOptions&{autoSelectFamily:boolean}={
        protocol:'https:',hostname:target.host,servername:target.host,port:443,path:target.path,
        method:'GET',family:4,autoSelectFamily:false,agent:false,signal:controller.signal,rejectUnauthorized:true,
        headers:{'User-Agent':'RoamTravelLinkImport/1.0','Accept':'text/html','Accept-Encoding':'identity','Accept-Language':'en-US,en;q=0.9'},
        lookup(host,opts,cb){
          if(host!==target.host||!isPublicTripcomAddress(pinned)){cb(new Error('DNS rejected'),opts.all?[]:'',4);return;}
          if(opts.all)cb(null,[{address:pinned,family:4}]);else cb(null,pinned,4);
        },
      };
      const req=request(options,res=>{
        const status=res.statusCode;
        if(status!==200){
          const code=status===401||status===403?'provider_denied':status===429?'provider_rate_limited':status&&status>=300&&status<400?'provider_redirect':'provider_http_error';
          resolve(failure(code,status));res.destroy();return;
        }
        const mime=res.headers['content-type']??'';
        const encoding=res.headers['content-encoding'];
        if(!/^text\/html(?:;|$)/i.test(mime)||encoding&&encoding.toLowerCase()!=='identity'){resolve(failure('unsupported_content'));res.destroy();return;}
        const length=res.headers['content-length'];
        if(length&&(!/^\d+$/.test(length)||Number(length)>MAX_HTML_BYTES)){resolve(failure('response_too_large'));res.destroy();return;}
        const parts:Buffer[]=[];let size=0;
        res.on('data',(chunk:Buffer)=>{
          size+=chunk.length;if(size>MAX_HTML_BYTES){resolve(failure('response_too_large'));res.destroy();req.destroy();return;}
          parts.push(chunk);
        });
        res.once('end',()=>resolve({ok:true,html:Buffer.concat(parts).toString('utf8')}));
        res.once('error',()=>resolve(failure(controller.signal.aborted?'timeout':'network_failed')));
        res.once('aborted',()=>resolve(failure(controller.signal.aborted?'timeout':'network_failed')));
      });
      req.once('error',()=>resolve(failure(controller.signal.aborted?'timeout':'network_failed')));
      req.end();
    });
  }catch{return failure(controller.signal.aborted?'timeout':'network_failed');}
  finally{clearTimeout(timer);}
}

export async function POST(request:NextRequest){
  // Same origin, signed-in only. No unauthenticated proxy, user-provided fetch
  // headers or external redirects. Errors return stable codes but no raw upstream text.
  if(request.headers.get('origin')!==request.nextUrl.origin||
    !/^application\/json\b/i.test(request.headers.get('content-type')??''))return error('Send a supported public activity link from Roam.',400);
  const body=await boundedBody(request);
  const raw=body&&typeof body==='object'&&'url' in body?body.url:undefined;
  const target=publicPageProvider(raw);
  if(!target)return error('That page is not currently supported for direct import. Paste its visible details or import a PDF or screenshot.',400);
  const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY??process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!supabaseUrl||!supabaseKey)return error('Sign in to Roam before importing a link.',401);
  try{
    const store=await cookies();
    const client=createServerClient(supabaseUrl,supabaseKey,{cookies:{getAll:()=>store.getAll(),setAll:(values:{name:string;value:string;options:CookieOptions}[])=>values.forEach(({name,value,options})=>store.set(name,value,options))}});
    const {data,error:authError}=await client.auth.getUser();
    if(authError||!data.user)return error('Sign in to Roam before importing a link.',401);
  }catch{return error('Could not verify your Roam sign-in.',401);}
  const result=await fetchPage(target);
  const imported=result.ok?parsePublicActivityPage(result.html,target.url):null;
  if(imported)return NextResponse.json(imported,{headers});
  const code=result.ok?'metadata_missing':result.code;
  const upstreamStatus=result.ok?undefined:result.upstreamStatus;
  const reason=code==='provider_denied'?'The source declined the request.':code==='provider_rate_limited'?'The source is temporarily limiting requests.':code==='metadata_missing'?'The page did not provide matching activity details.':code==='provider_redirect'?'The page redirected and could not be imported safely.':'The source could not be reached or returned unsupported data.';
  return NextResponse.json({code,error:reason+(upstreamStatus?' (HTTP '+upstreamStatus+')':'')+' Paste the visible details or import a PDF or screenshot.',...(upstreamStatus?{upstreamStatus}:{})},{status:422,headers});
}
