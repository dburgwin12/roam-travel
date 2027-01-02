/** One-time private trip share links. Phone numbers and QR data stay entirely
 * in the browser; no external messaging or QR generation service is used. */
import type { SupabaseClient } from '@supabase/supabase-js';

const TOKEN=/^[0-9a-f]{64}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type OwnerShareInviteStatus='open'|'pending'|'approved'|'denied'|'revoked'|'expired';
export type GuestShareInviteStatus='available'|'pending'|'approved'|'already_member'|'denied'|'unavailable'|'verification_required';
export interface ShareInvite {
  id:string;
  status:OwnerShareInviteStatus;
  created_at:string;
  expires_at:string;
  requested_at:string|null;
  requester_name:string|null;
  requester_email:string|null;
  decided_at:string|null;
}
export interface NewShareInvite {id:string;token:string;expires_at:string}
export interface GuestShareStatus {status:GuestShareInviteStatus;approved_trip_id:string|null}
export function isShareInviteToken(value:unknown):value is string{return typeof value==='string'&&TOKEN.test(value);}
export function shareInvitePath(token:string):string {
  if(!isShareInviteToken(token))throw new Error('Invalid join link.');
  return '/join/'+token;
}
export function shareInviteUrl(origin:string,token:string):string {
  const url=new URL(origin);
  if(url.origin!==origin||url.username||url.password||
     (url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))))throw new Error('Invalid Roam address.');
  return origin+shareInvitePath(token);
}
/** Accept only an explicitly international number, with harmless formatting.
 * Return null for invalid input; an empty string is a valid no-recipient choice. */
export function normalizeSharePhone(raw:string):string|null {
  if(/[\x00-\x1f\x7f]/.test(raw))return null;
  const value=raw.trim();
  if(!value)return '';
  if(value.length>40||!/^\+[0-9() .-]+$/.test(value))return null;
  const number=value.replace(/[() .-]/g,'');
  return /^\+[1-9]\d{6,14}$/.test(number)?number:null;
}
export function shareInviteSmsHref(phone:string,link:string):string|null {
  const recipient=normalizeSharePhone(phone);
  if(recipient===null)return null;
  try{
    const url=new URL(link);
    const token=url.pathname.startsWith('/join/')?url.pathname.slice(6):'';
    if(url.search||url.hash||shareInviteUrl(url.origin,token)!==link)return null;
    // RFC 5724 sms: URI. User must review and send from the native composer.
    return 'sms:'+recipient+'?body='+encodeURIComponent('I invited you to join my private Roam trip! Request access here: '+link);
  }catch{return null;}
}
export function normalizeShareName(raw:string):string|null {
  if(raw.length>160||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(raw))return null;
  const name=raw.trim().replace(/\s+/g,' ');
  return name.length>=1&&name.length<=80?name:null;
}
const ownerStatuses=new Set<string>(['open','pending','approved','denied','revoked','expired']);
const guestStatuses=new Set<string>(['available','pending','approved','already_member','denied','unavailable','verification_required']);
function row(value:unknown):Record<string,unknown>|null {
  const candidate=Array.isArray(value)?value[0]:value;
  return candidate&&typeof candidate==='object'&&!Array.isArray(candidate)?candidate as Record<string,unknown>:null;
}
function date(value:unknown):value is string{return typeof value==='string'&&Number.isFinite(Date.parse(value));}
function isUuid(value:unknown):value is string{return typeof value==='string'&&UUID.test(value);}
function guestResult(value:unknown):GuestShareStatus {
  const record=row(value);
  if(!record||typeof record.status!=='string'||!guestStatuses.has(record.status))throw new Error('Could not check this link. Please try again.');
  const status=record.status as GuestShareInviteStatus;
  if(status==='approved'||status==='already_member'){
    if(!isUuid(record.approved_trip_id))throw new Error('Could not open the trip. Please check your dashboard.');
    return {status,approved_trip_id:record.approved_trip_id};
  }
  // Discard any unexpected trip identifier in a pre-approval response.
  return {status,approved_trip_id:null};
}
export async function createShareInvite(client:SupabaseClient,tripId:string):Promise<NewShareInvite> {
  if(!isUuid(tripId))throw new Error('Invalid trip.');
  const {data,error}=await client.rpc('create_trip_share_invite',{p_trip:tripId});
  if(error)throw new Error(error.code==='22023'?'You have too many active or recent links. Revoke unused links or try later.':'Only the trip owner can create a share link.');
  const result=row(data);
  if(!result||!isUuid(result.id)||!isShareInviteToken(result.token)||!date(result.expires_at))throw new Error('The link could not be created. Refresh the invite list before trying again.');
  return {id:result.id,token:result.token,expires_at:result.expires_at};
}
export async function listShareInvites(client:SupabaseClient,tripId:string):Promise<ShareInvite[]> {
  const {data,error}=await client.rpc('list_trip_share_invites',{p_trip:tripId});
  if(error||!Array.isArray(data))throw new Error('Could not load share invites. Refresh to try again.');
  return data.flatMap(value=>{
    const record=row(value);
    if(!record||!isUuid(record.id)||typeof record.status!=='string'||!ownerStatuses.has(record.status)||!date(record.created_at)||!date(record.expires_at))return [];
    // Whitelist fields explicitly, so token hashes or extra data cannot enter UI state.
    return [{id:record.id,status:record.status as OwnerShareInviteStatus,created_at:record.created_at,expires_at:record.expires_at,
      requested_at:date(record.requested_at)?record.requested_at:null,
      requester_name:typeof record.requester_name==='string'?record.requester_name.slice(0,80):null,
      requester_email:typeof record.requester_email==='string'?record.requester_email.slice(0,254):null,
      decided_at:date(record.decided_at)?record.decided_at:null}];
  });
}
export async function getShareInviteStatus(client:SupabaseClient,token:string):Promise<GuestShareStatus> {
  if(!isShareInviteToken(token))return {status:'unavailable',approved_trip_id:null};
  const {data,error}=await client.rpc('get_trip_share_invite_status',{p_token:token});
  if(error)throw new Error('Could not check this link. Sign in and try again.');
  return guestResult(data);
}
export async function requestShareInvite(client:SupabaseClient,token:string,displayName:string):Promise<GuestShareStatus>{
  if(!isShareInviteToken(token))return {status:'unavailable',approved_trip_id:null};
  const name=normalizeShareName(displayName);
  if(!name)throw new Error('Enter the name you want the organizer to see (1–80 characters).');
  const {data,error}=await client.rpc('request_trip_share_invite',{p_token:token,p_display_name:name});
  if(error)throw new Error('Could not request access. Refresh this link before trying again.');
  return guestResult(data);
}
export async function decideShareInvite(client:SupabaseClient,tripId:string,id:string,approve:boolean):Promise<'approved'|'denied'> {
  if(!isUuid(tripId)||!isUuid(id))throw new Error('Invalid invitation.');
  const {data,error}=await client.rpc('decide_trip_share_invite',{p_trip:tripId,p_invite:id,p_approve:approve});
  if(error||data!==(approve?'approved':'denied'))throw new Error(approve?'Could not approve. The link may have expired or the requester’s verified email may have changed. Refresh or ask them to use a new link.':'Could not deny this request. Refresh the invite list.');
  return data;
}
export async function revokeShareInvite(client:SupabaseClient,tripId:string,id:string):Promise<'revoked'|'approved'|'denied'> {
  if(!isUuid(tripId)||!isUuid(id))throw new Error('Invalid invitation.');
  const {data,error}=await client.rpc('revoke_trip_share_invite',{p_trip:tripId,p_invite:id});
  if(error||!['revoked','approved','denied'].includes(String(data)))throw new Error('Could not revoke this link. Refresh the invite list.');
  return data as 'revoked'|'approved'|'denied';
}
