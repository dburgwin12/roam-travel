'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Bell, CalendarDays, Check, ChevronUp, CircleAlert, Clipboard, LockKeyhole, Megaphone, MessageCircle, RefreshCw, Send, Share2, UserRound } from 'lucide-react';
import {
  assertTripChatAccess, chatShareText, chatSmsLink, cleanChatBody, getLatestTripAnnouncement, getOwnChatName,
  getTripChatCursor, getTripChatMessages, getTripChatUnreadCount, isUnreadChatMessage, markTripChatRead,
  mergeChatMessages, postTripChatMessage, saveOwnChatName, watchTripChat,
  type ChatKind, type TripChatMessage,
} from '@/lib/trip-chat';
import './trip-chat.css';

interface ChatProps {
  client: SupabaseClient;
  tripId: string;
  userId: string;
  canAnnounce: boolean;
  tripTitle?: string;
  onAnnouncementPosted?: (announcementId: string) => Promise<void>;
}
interface SummaryProps {
  client: SupabaseClient;
  tripId: string;
  userId: string;
  onOpen: () => void;
}

function formatTime(date: string): string {
  const parsed = new Date(date);
  if (!Number.isFinite(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit'}).format(parsed);
}
function formatDay(date: string): string {
  const parsed = new Date(date);
  if (!Number.isFinite(parsed.getTime())) return '';
  const today = new Date();
  if (parsed.toDateString() === today.toDateString()) return 'Today';
  return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric'}).format(parsed);
}
function dayKey(date: string) { return new Date(date).toDateString(); }
function explain(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' &&
    !/schema cache|relation .* does not exist|column .* does not exist/i.test(error.message)) {
    if ('code' in error && error.code === '42501') return 'You do not have permission to do that in this trip.';
    if (error.message.includes('permission')) return 'You do not have permission to do that in this trip.';
    if (error instanceof Error) return error.message;
  }
  return fallback;
}

/** Mount on the trip page (all tabs), so the unread badge persists on refresh.
 * Counts only messages from other travelers after your own persisted cursor. */
export function useTripChatUnread(client: SupabaseClient|null,tripId?: string,userId?: string): number {
  const [count,setCount] = useState(0);
  const [loadedKey,setLoadedKey] = useState('');
  const key = tripId && userId ? tripId + ':' + userId : '';
  useEffect(()=>{
    if(!client||!tripId||!userId)return;
    let active = true;
    let running = false;
    let queued = false;
    const refresh = async () => {
      if(!active)return;
      if(running){queued=true;return;}
      running=true;
      try {
        const value=await getTripChatUnreadCount(client,tripId,userId);
        if(active){setCount(value);setLoadedKey(key);}
      }catch{if(active){setCount(0);setLoadedKey(key);}}
      finally{running=false;if(queued&&active){queued=false;void refresh();}}
    };
    void refresh();
    const unsubscribe=watchTripChat(tripId,()=>void refresh(),{watchRead:true,userId});
    return()=>{active=false;unsubscribe();};
  },[client,tripId,userId,key]);
  return loadedKey===key?count:0;
}

/** Latest real organizer announcement. This summary never marks it read; the
 * read cursor advances only when the traveler enters the full Chat tab. */
export function TripAnnouncementSummary({client,tripId,userId,onOpen}: SummaryProps) {
  const [latest,setLatest] = useState<TripChatMessage|null>(null);
  const [unread,setUnread] = useState(false);
  const [loading,setLoading] = useState(true);
  const [failed,setFailed] = useState(false);
  const [resolvedTrip,setResolvedTrip] = useState('');
  const summaryKey=tripId+':'+userId;
  useEffect(()=>{
    let active=true;
    let running=false;
    let queued=false;
    async function refresh(){
      if(!active)return;
      if(running){queued=true;return;}
      running=true;
      try {
        const [item,cursor] = await Promise.all([getLatestTripAnnouncement(client,tripId),getTripChatCursor(client,tripId,userId)]);
        if(active){setLatest(item);setUnread(Boolean(item&&isUnreadChatMessage(item,cursor,userId)));setFailed(false);setResolvedTrip(summaryKey);setLoading(false);}
      }catch{if(active){setLatest(null);setUnread(false);setFailed(true);setResolvedTrip(summaryKey);setLoading(false);}}
      finally{running=false;if(queued&&active){queued=false;void refresh();}}
    }
    void refresh();
    const unsubscribe=watchTripChat(tripId,()=>void refresh(),{watchRead:true,userId});
    return()=>{active=false;unsubscribe();};
  },[client,tripId,userId,summaryKey]);
  const announcement = resolvedTrip===summaryKey?latest:null;
  return <section className="roam-chat-summary" aria-label="Latest organizer announcement">
    <div className="rc-summaryIcon"><Megaphone size={23} aria-hidden="true"/></div>
    <div className="rc-summaryBody">
      <div className="rc-summaryTitle"><h3>Latest announcement</h3>{announcement&&unread&&<span className="rc-newBadge"><Bell size={12}/> New</span>}</div>
      {loading||resolvedTrip!==summaryKey?<p>Checking for updates…</p>:failed?<p>Group updates could not be loaded.</p>:announcement?<><p className="rc-summaryMessage">{announcement.body}</p><small>{announcement.sender_name} · {formatDay(announcement.created_at)} {formatTime(announcement.created_at)}</small></>:<p>No announcements yet. Your organizers can post important trip updates in Chat.</p>}
    </div>
    <button type="button" className="rc-secondary" onClick={onOpen}>Open chat <MessageCircle size={15}/></button>
  </section>;
}

function roleBadge(role: TripChatMessage['sender_role']): string {
  return role==='owner'?'Trip owner':role==='co_organizer'?'Co-organizer':'Traveler';
}

export default function TripChat({client,tripId,userId,canAnnounce,tripTitle,onAnnouncementPosted}:ChatProps) {
  const [messages,setMessages] = useState<TripChatMessage[]>([]);
  const [hasOlder,setHasOlder] = useState(false);
  const [loading,setLoading] = useState(true);
  const [olderLoading,setOlderLoading] = useState(false);
  const [connectedTrip,setConnectedTrip] = useState('');
  const [failure,setFailure] = useState('');
  const [notice,setNotice] = useState('');
  const [notificationWarning,setNotificationWarning] = useState('');
  const [draft,setDraft] = useState('');
  const [kind,setKind] = useState<ChatKind>('message');
  const [sending,setSending] = useState(false);
  const [name,setName] = useState('');
  const [editingName,setEditingName] = useState(false);
  const [nameSaving,setNameSaving] = useState(false);
  const [shareMenu,setShareMenu] = useState(false);
  const [scrollHint,setScrollHint] = useState(false);
  const [accessLost,setAccessLost] = useState(false);
  const messageArea = useRef<HTMLDivElement>(null);
  const nonce = useRef('');
  const mounted = useRef(false);
  const generation = useRef(0);
  const nearBottom = useRef(true);
  const lastCursor = useRef(0);
  const currentMessages = useRef<TripChatMessage[]>([]);
  const initialized = useRef(false);
  const readInFlight = useRef(0);
  const readNext = useRef(0);
  const refreshRef = useRef<()=>void>(()=>{});
  const olderInFlight = useRef(false);
  const sendInFlight = useRef(false);
  const activeKey = tripId+':'+userId;
  const sameTrip = connectedTrip===activeKey;
  const visibleMessages = sameTrip?messages:[];
  const canPost = sameTrip && initialized.current && !accessLost && !loading;

  const markRead = useCallback(async (sequence:number)=>{
    const epoch=generation.current;
    const stillActive=()=>mounted.current&&generation.current===epoch;
    if(!stillActive()||document.visibilityState!=='visible'||sequence<=lastCursor.current||sequence<=0)return;
    readNext.current=Math.max(readNext.current,sequence);
    if(readInFlight.current)return;
    while(stillActive()&&readNext.current>lastCursor.current&&document.visibilityState==='visible') {
      const target=readNext.current;
      readInFlight.current=target;
      try {await markTripChatRead(client,tripId,userId,target);if(!stillActive())return;lastCursor.current=Math.max(lastCursor.current,target);}
      catch {
        // The persisted cursor remains authoritative. A future visible refresh
        // retries the mark without clearing unread state locally.
        break;
      }
      finally {if(stillActive())readInFlight.current=0;}
    }
  },[client,tripId,userId]);

  useEffect(()=>{
    mounted.current=true;
    generation.current++;
    initialized.current=false;currentMessages.current=[];readNext.current=0;readInFlight.current=0;lastCursor.current=0;nearBottom.current=true;olderInFlight.current=false;sendInFlight.current=false;
    let active=true;
    let running=false;
    let queued=false;
    async function refresh(){
      if(!active)return;
      if(running){queued=true;return;}
      running=true;
      try {
        await assertTripChatAccess(client,tripId);
        const page = await getTripChatMessages(client,tripId);
        if(!active)return;
        const wasInitial = !initialized.current;
        const old = currentMessages.current;
        const oldMax = old.at(-1)?.sequence??0;
        const latestStart = page.messages[0]?.sequence??0;
        // Retain loaded older history when the newest page overlaps it.
        // If there is a large gap, reset to latest and let the traveler load
        // older messages again instead of silently skipping a page.
        const retainOlder = !wasInitial && latestStart>0 && latestStart<=oldMax+1;
        const older = retainOlder ? old.filter(item=>item.sequence<latestStart) : [];
        const merged=mergeChatMessages(older,page.messages);
        setHasOlder(previous=>older.length?previous:page.hasOlder);
        currentMessages.current=merged;
        setMessages(merged);
        setConnectedTrip(activeKey);
        setAccessLost(false);
        setFailure('');
        setLoading(false);
        initialized.current=true;
        if(wasInitial||nearBottom.current){
          nearBottom.current=true;setScrollHint(false);
          requestAnimationFrame(()=>{
            if(!active)return;
            if(messageArea.current)messageArea.current.scrollTop=messageArea.current.scrollHeight;
            const sequence=merged.at(-1)?.sequence;
            if(sequence)void markRead(sequence);
          });
        }else if(merged.some(item=>item.sequence>oldMax))setScrollHint(true);
      }catch(error){
        if(!active)return;
        const denied=error instanceof Error&&/no longer have access/i.test(error.message);
        if(denied){
          currentMessages.current=[];setMessages([]);setHasOlder(false);setConnectedTrip(activeKey);setAccessLost(true);
        }else if(!initialized.current){
          currentMessages.current=[];setMessages([]);setConnectedTrip(activeKey);setAccessLost(false);
        }
        setFailure(explain(error,'Chat could not load. Please refresh and try again.'));
        setLoading(false);
      }finally{
        running=false;
        if(queued&&active){queued=false;void refresh();}
      }
    }
    refreshRef.current=()=>void refresh();
    setLoading(true);
    setFailure('');setNotice('');setNotificationWarning('');setDraft('');setKind('message');setSending(false);setOlderLoading(false);setScrollHint(false);setAccessLost(false);setName('');setEditingName(false);setNameSaving(false);setShareMenu(false);
    nonce.current='';
    void getOwnChatName(client,userId).then(value=>{if(active)setName(value);}).catch(()=>{});
    void getTripChatCursor(client,tripId,userId).then(value=>{if(active)lastCursor.current=Math.max(lastCursor.current,value);}).catch(()=>{});
    void refresh();
    const unsubscribe=watchTripChat(tripId,()=>void refresh(),{interval:5000});
    return()=>{active=false;mounted.current=false;unsubscribe();refreshRef.current=()=>{};};
  },[activeKey,client,tripId,userId,markRead]);

  function scrollToLatest() {
    if(messageArea.current)messageArea.current.scrollTop=messageArea.current.scrollHeight;
    nearBottom.current=true;setScrollHint(false);
    const seq=currentMessages.current.at(-1)?.sequence;
    if(seq)void markRead(seq);
  }
  function onScroll(){
    const area=messageArea.current;
    if(!area)return;
    nearBottom.current=area.scrollHeight-area.scrollTop-area.clientHeight<85;
    if(nearBottom.current){
      setScrollHint(false);
      const latest=currentMessages.current.at(-1)?.sequence;
      if(latest)void markRead(latest);
    }
  }
  async function loadOlder(){
    if(olderInFlight.current||!currentMessages.current.length||!hasOlder||accessLost)return;
    const first=currentMessages.current[0].sequence;
    const epoch=generation.current;
    const stillActive=()=>mounted.current&&generation.current===epoch;
    olderInFlight.current=true;setOlderLoading(true);
    try{
      await assertTripChatAccess(client,tripId);
      const page=await getTripChatMessages(client,tripId,first);
      if(!stillActive())return;
      const oldHeight=messageArea.current?.scrollHeight??0;
      const oldScroll=messageArea.current?.scrollTop??0;
      nearBottom.current=false;
      const merged=mergeChatMessages(page.messages,currentMessages.current);
      currentMessages.current=merged;setMessages(merged);setHasOlder(page.hasOlder);
      requestAnimationFrame(()=>{if(stillActive()&&messageArea.current)messageArea.current.scrollTop=messageArea.current.scrollHeight-oldHeight+oldScroll;});
    }catch(error){if(stillActive())setFailure(explain(error,'Could not load earlier messages.'));}
    finally{if(stillActive()){olderInFlight.current=false;setOlderLoading(false);}}
  }

  async function sendMessage(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(sendInFlight.current||!canPost)return;
    const postKind=kind;
    const epoch=generation.current;
    const stillActive=()=>mounted.current&&generation.current===epoch;
    if(postKind==='announcement'&&!canAnnounce){setFailure('Only organizers can post announcements.');return;}
    let body:string;
    try{body=cleanChatBody(draft);}catch(error){setFailure(explain(error,'Enter a message.'));return;}
    if(!nonce.current)nonce.current=crypto.randomUUID();
    sendInFlight.current=true;setSending(true);setFailure('');setNotice('');setNotificationWarning('');
    try{
      const posted=await postTripChatMessage(client,tripId,userId,body,postKind,nonce.current);
      // Invoke only once for a confirmed new organizer post, even if the
      // user navigated away while the message request was in flight. The
      // optional callback must separately verify authorization/deduplicate.
      const notify = postKind==='announcement'&&posted.created&&canAnnounce&&onAnnouncementPosted
        ? Promise.resolve().then(()=>onAnnouncementPosted(posted.message.id)).catch(()=>{
            if(stillActive())setNotificationWarning('The announcement is saved. Push notifications were unavailable.');
          })
        : Promise.resolve();
      if(!stillActive()){await notify;return;}
      nonce.current='';
      const merged=mergeChatMessages(currentMessages.current,[posted.message]);
      currentMessages.current=merged;setMessages(merged);setDraft('');setKind('message');
      setNotice(postKind==='announcement'?'Announcement posted for your crew.':'Message sent.');
      requestAnimationFrame(()=>{if(stillActive())scrollToLatest();});
      // Only newly inserted announcements trigger the optional callback. A
      // timed-out insert retry returns created:false, so notification isn't sent
      // twice. Callback failure does not undo the successful chat post.
      await notify;
    }catch(error){if(stillActive())setFailure(explain(error,'Your message could not be confirmed. Try again with the same draft.'));}
    finally{if(stillActive()){sendInFlight.current=false;setSending(false);}}
  }
  async function changeName(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const epoch=generation.current;
    const stillActive=()=>mounted.current&&generation.current===epoch;
    setNameSaving(true);setFailure('');
    try{
      const saved=await saveOwnChatName(client,userId,name);
      if(stillActive()){setName(saved);setEditingName(false);setNotice('Your display name is saved for future messages.');}
    }catch(error){if(stillActive())setFailure(explain(error,'Could not save your display name.'));}
    finally{if(stillActive())setNameSaving(false);}
  }
  function setDraftText(value:string) {
    if(value!==draft&&nonce.current)nonce.current='';
    setDraft(value);
  }
  function selectKind(value:ChatKind){
    if(value!==kind&&nonce.current)nonce.current='';
    setKind(value);
  }

  async function shareUpdate(){
    const text=chatShareText(window.location.origin);
    if(navigator.share){
      try{await navigator.share({text});return;}
      catch(error){if(error instanceof Error&&error.name==='AbortError')return;}
    }
    setShareMenu(true);
  }
  async function copyUpdate(){
    try{
      await navigator.clipboard.writeText(chatShareText(window.location.origin));
      setNotice('Generic Roam link copied. Share it with your invited crew.');
    }catch{setFailure('Clipboard unavailable. Open the SMS composer instead.');}
  }
  function composeSMS(){
    window.location.href=chatSmsLink(window.location.origin,/iPhone|iPad|iPod/.test(navigator.userAgent));
  }

  return <section className="roam-chat" aria-labelledby="roam-chat-heading">
    <div className="rc-heading">
      <div className="rc-title">
        <span className="rc-titleIcon"><MessageCircle size={25}/></span>
        <div><span className="rc-kicker">YOUR PEOPLE, YOUR PLANS</span><h2 id="roam-chat-heading">Trip chat</h2><p>{tripTitle?tripTitle+' crew':'Your travel crew'} · Private group conversation</p></div>
      </div>
      <div className="rc-headingActions"><button type="button" className="rc-secondary" disabled={!canPost} onClick={()=>setEditingName(value=>!value)}><UserRound size={16}/> <span>My name</span></button><button type="button" className="rc-secondary" onClick={()=>void shareUpdate()} disabled={!canPost}><Share2 size={16}/> <span>Share update</span></button><button type="button" className="rc-secondary" aria-label="Refresh chat" onClick={()=>refreshRef.current()}><RefreshCw size={16}/></button></div>
    </div>
    <div className="rc-privacy"><LockKeyhole size={15}/> Only authorized members of this trip can view its messages and announcements.</div>
    {sameTrip&&editingName&&<form className="rc-nameForm" onSubmit={changeName}><label htmlFor="chat-display-name">Display name for future chat messages</label><div><input id="chat-display-name" maxLength={60} value={name} onChange={event=>setName(event.target.value)} placeholder="Your first name"/><button className="rc-primary" disabled={nameSaving||!name.trim()} type="submit">{nameSaving?'Saving…':'Save name'}</button><button className="rc-secondary" type="button" onClick={()=>setEditingName(false)}>Cancel</button></div><small>Other travelers will see this name, not your account email.</small></form>}
    {sameTrip&&shareMenu&&<div className="rc-shareMenu"><p>Share a generic Roam link. No chat or booking details are included.</p><button type="button" className="rc-secondary" onClick={composeSMS}>Open SMS composer</button><button type="button" className="rc-secondary" onClick={()=>void copyUpdate()}><Clipboard size={15}/> Copy link</button><button type="button" className="rc-secondary" onClick={()=>setShareMenu(false)}>Close</button></div>}
    {sameTrip&&failure&&<p className="rc-error" role="alert"><CircleAlert size={17}/>{failure}</p>}
    {sameTrip&&notificationWarning&&<p className="rc-error" role="status"><CircleAlert size={17}/>{notificationWarning}</p>}
    <div className="rc-messageArea" ref={messageArea} onScroll={onScroll} aria-label="Trip chat messages" aria-busy={loading||!sameTrip} tabIndex={0}>
      {loading||!sameTrip?<div className="rc-empty"><MessageCircle size={29}/><p>Loading your private conversation…</p></div>
      :accessLost?<div className="rc-empty"><LockKeyhole size={29}/><strong>Chat access ended</strong><p>Only current trip members can read this conversation.</p></div>
      :visibleMessages.length===0?<div className="rc-empty"><MessageCircle size={35}/><strong>Your crew&apos;s conversation starts here.</strong><p>Share plans, coordinate arrivals, and keep everyone in the loop.</p></div>
      :<>
        {hasOlder&&<div className="rc-older"><button type="button" className="rc-secondary" disabled={olderLoading} onClick={()=>void loadOlder()}><ChevronUp size={16}/>{olderLoading?'Loading…':'Load earlier messages'}</button></div>}
        {visibleMessages.map((item,index)=>{
          const own=item.sender_id===userId;
          const showDay=index===0||dayKey(item.created_at)!==dayKey(visibleMessages[index-1].created_at);
          return <div key={item.id}>
            {showDay&&<div className="rc-dayDivider"><CalendarDays size={13}/><span>{formatDay(item.created_at)}</span></div>}
            {item.kind==='announcement'
              ?<article className="rc-announcement"><div className="rc-announcementTop"><span><Megaphone size={18}/> Organizer announcement</span><time dateTime={item.created_at}>{formatTime(item.created_at)}</time></div><p>{item.body}</p><div className="rc-author">{own?'You':item.sender_name} · {roleBadge(item.sender_role)}</div></article>
              :<article className={'rc-messageRow'+(own?' rc-own':'')}><div className="rc-avatar" aria-hidden="true">{own?'Y':item.sender_name.trim().slice(0,1).toUpperCase()||'T'}</div><div className="rc-messageBody"><div className="rc-messageAuthor"><span>{own?'You':item.sender_name}</span>{item.sender_role!=='member'&&<span className="rc-role">{roleBadge(item.sender_role)}</span>}<time dateTime={item.created_at}>{formatTime(item.created_at)}</time></div><p className="rc-bubble">{item.body}</p></div></article>}
          </div>;
        })}
      </>}
    </div>
    {scrollHint&&<button type="button" className="rc-newMessages" onClick={scrollToLatest}><Bell size={15}/> New messages · Jump to latest</button>}
    {canPost&&<form className="rc-composer" onSubmit={sendMessage}>
      {canAnnounce&&<div className="rc-composerModes" aria-label="Post type"><button type="button" aria-pressed={kind==='message'} onClick={()=>selectKind('message')} disabled={sending}><MessageCircle size={15}/> Message</button><button type="button" aria-pressed={kind==='announcement'} onClick={()=>selectKind('announcement')} disabled={sending}><Megaphone size={15}/> Announcement</button></div>}
      {kind==='announcement'&&canAnnounce&&<div className="rc-announceHint"><Megaphone size={15}/> This will be highlighted as an organizer announcement on your crew&apos;s Home and Chat tabs.</div>}
      <label htmlFor="trip-chat-draft" className="rc-srOnly">{kind==='announcement'?'Write an announcement':'Write a chat message'}</label>
      <div className="rc-composeRow"><textarea id="trip-chat-draft" rows={3} maxLength={2000} value={draft} placeholder={kind==='announcement'?'What should your crew know?':'Message your travel crew…'} onChange={event=>setDraftText(event.target.value)} disabled={sending}/><button className="rc-primary" type="submit" disabled={sending||!draft.trim()}><Send size={17}/>{sending?'Sending…':kind==='announcement'?'Post update':'Send'}</button></div>
      <div className="rc-composeFooter"><small>Plain text · {draft.length}/2,000</small>{notice&&<span role="status"><Check size={14}/> {notice}</span>}</div>
    </form>}
  </section>;
}
