import type { SupabaseClient } from '@supabase/supabase-js';

export type ChatKind = 'message' | 'announcement';
export type ChatSenderRole = 'owner' | 'co_organizer' | 'member';
export interface TripChatMessage {
  id: string;
  trip_id: string;
  sender_id: string;
  client_nonce: string;
  sequence: number;
  kind: ChatKind;
  body: string;
  sender_name: string;
  sender_role: ChatSenderRole;
  created_at: string;
}
export interface TripChatPage {
  messages: TripChatMessage[];
  hasOlder: boolean;
}
export const CHAT_PAGE_SIZE = 50;
const SELECT_FIELDS = 'id,trip_id,sender_id,client_nonce,sequence,kind,body,sender_name,sender_role,created_at';
export const CHAT_READ_EVENT = 'roam:chat-read';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function cleanChatBody(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || [...trimmed].length > 2000) throw new Error('Enter between 1 and 2,000 characters.');
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(trimmed)) throw new Error('The message contains unsupported characters.');
  return trimmed;
}
export function cleanChatName(value: string): string {
  const name = value.trim().replace(/\s+/g,' ');
  if (!name || [...name].length > 60 || /[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(name)) {
    throw new Error('Choose a display name between 1 and 60 characters.');
  }
  if (/@/.test(name)) throw new Error('Use a name, not an email address.');
  return name;
}
export function mergeChatMessages(previous: readonly TripChatMessage[], next: readonly TripChatMessage[]): TripChatMessage[] {
  return [...new Map([...previous,...next].map(item=>[item.id,item])).values()].sort((a,b)=>a.sequence-b.sequence);
}
export function isUnreadChatMessage(message: Pick<TripChatMessage,'sequence'|'sender_id'>, cursor: number, currentUserId: string): boolean {
  return message.sender_id !== currentUserId && message.sequence > cursor;
}

export async function assertTripChatAccess(client: SupabaseClient, tripId: string): Promise<void> {
  const { data, error } = await client.from('trips').select('id').eq('id',tripId).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('You no longer have access to this trip chat.');
}

export async function getTripChatMessages(client: SupabaseClient, tripId: string, before?: number): Promise<TripChatPage> {
  let query = client.from('trip_chat_messages').select(SELECT_FIELDS).eq('trip_id',tripId);
  if (before !== undefined) query = query.lt('sequence',before);
  const { data,error } = await query.order('sequence',{ascending:false}).limit(CHAT_PAGE_SIZE+1);
  if (error) throw error;
  const rows = (data??[]) as unknown as TripChatMessage[];
  return { messages: rows.slice(0, CHAT_PAGE_SIZE).reverse(), hasOlder: rows.length > CHAT_PAGE_SIZE };
}

export async function getLatestTripAnnouncement(client: SupabaseClient, tripId: string): Promise<TripChatMessage|null> {
  const { data,error } = await client.from('trip_chat_messages').select(SELECT_FIELDS).eq('trip_id',tripId).eq('kind','announcement').order('sequence',{ascending:false}).limit(1).maybeSingle();
  if (error) throw error;
  return data as unknown as TripChatMessage|null;
}

export async function getTripChatCursor(client: SupabaseClient, tripId: string, userId: string): Promise<number> {
  const { data,error } = await client.from('trip_chat_read_cursors').select('last_read_sequence').eq('trip_id',tripId).eq('user_id',userId).maybeSingle();
  if (error) throw error;
  return typeof data?.last_read_sequence === 'number' && Number.isSafeInteger(data.last_read_sequence) ? data.last_read_sequence : 0;
}

export async function getTripChatUnreadCount(client: SupabaseClient, tripId: string, userId: string): Promise<number> {
  const cursor = await getTripChatCursor(client,tripId,userId);
  const { count,error } = await client.from('trip_chat_messages').select('id',{count:'exact',head:true}).eq('trip_id',tripId).gt('sequence',cursor).neq('sender_id',userId);
  if (error) throw error;
  return count??0;
}

export async function markTripChatRead(client: SupabaseClient, tripId: string, userId: string, sequence: number): Promise<void> {
  if (!Number.isSafeInteger(sequence) || sequence <= 0) return;
  const { error } = await client.from('trip_chat_read_cursors').upsert({trip_id:tripId,user_id:userId,last_read_sequence:sequence},{onConflict:'trip_id,user_id'});
  if (error) throw error;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CHAT_READ_EVENT,{detail:{tripId,userId}}));
}

export async function postTripChatMessage(client: SupabaseClient, tripId: string, userId: string, raw: string, kind: ChatKind, nonce: string): Promise<{message:TripChatMessage;created:boolean}> {
  const body = cleanChatBody(raw);
  if (!UUID.test(nonce) || !['message','announcement'].includes(kind)) throw new Error('Invalid chat message.');
  const { data,error } = await client.from('trip_chat_messages').insert({
    trip_id:tripId,sender_id:userId,body,kind,client_nonce:nonce,
  }).select(SELECT_FIELDS).single();
  if (!error && data) return {message:data as unknown as TripChatMessage,created:true};
  if (error?.code === '23505') {
    // Retry a timed-out send with its original client nonce. No duplicate post
    // or announcement notification when the first attempt already succeeded.
    const {data:existing,error:lookupError} = await client.from('trip_chat_messages').select(SELECT_FIELDS).eq('trip_id',tripId).eq('sender_id',userId).eq('client_nonce',nonce).maybeSingle();
    if (!lookupError && existing) {
      const message = existing as unknown as TripChatMessage;
      if (message.kind !== kind || message.body !== body) throw new Error('The previous draft was already sent. Start a new message.');
      return {message,created:false};
    }
  }
  throw error ?? new Error('Could not send your chat message.');
}

export async function getOwnChatName(client: SupabaseClient, userId: string): Promise<string> {
  const { data,error } = await client.from('profiles').select('display_name').eq('id',userId).maybeSingle();
  if (error) throw error;
  return typeof data?.display_name === 'string' ? data.display_name : '';
}
export async function saveOwnChatName(client: SupabaseClient, userId: string, name: string): Promise<string> {
  const display_name = cleanChatName(name);
  const {data,error} = await client.from('profiles').update({display_name}).eq('id',userId).select('display_name').single();
  if (error) throw error;
  return data.display_name;
}

/** No message bodies or booking URLs are put in any external SMS/share link. */
export function chatShareText(origin: string): string {
  const url = new URL(origin);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Invalid site.');
  return 'Check Roam for our latest trip updates: ' + url.origin + '/dashboard';
}
export function chatSmsLink(origin: string, appleMobile=false): string {
  return (appleMobile ? 'sms:&body=' : 'sms:?body=') + encodeURIComponent(chatShareText(origin));
}

/** Visible-tab polling through authenticated REST preserves strict privacy.
 * Supabase Postgres Changes DELETE events do not enforce RLS: publishing
 * these tables could expose even a deleted cursor's trip/user primary key.
 * Local read events update the same-page unread badge immediately.
 */
export function watchTripChat(
  tripId:string,onChange:()=>void,
  options:{watchRead?:boolean; userId?:string; interval?:number}={}
):()=>void {
  if (!UUID.test(tripId)) return ()=>{};
  let active = true;
  const refresh = () => { if (active && (typeof document === 'undefined' || document.visibilityState === 'visible')) onChange(); };
  const timer = setInterval(refresh,options.interval??15000);
  const localRead = (event:Event) => {
    const detail = (event as CustomEvent<{tripId?:string;userId?:string}>).detail;
    if (options.watchRead && detail?.tripId===tripId && detail?.userId===options.userId) refresh();
  };
  if(typeof window!=='undefined'){
    window.addEventListener('focus',refresh);
    window.addEventListener(CHAT_READ_EVENT,localRead);
    document.addEventListener('visibilitychange',refresh);
  }
  return ()=>{
    active=false;clearInterval(timer);
    if(typeof window!=='undefined'){
      window.removeEventListener('focus',refresh);
      window.removeEventListener(CHAT_READ_EVENT,localRead);
      document.removeEventListener('visibilitychange',refresh);
    }
  };
}
