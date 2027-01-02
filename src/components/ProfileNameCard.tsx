'use client';
import { FormEvent,useState } from 'react';
import { Compass,UserRound,Users,ArrowRight,LogOut } from 'lucide-react';
import {profileNameError,validProfileName} from '@/lib/profile-name-core';
import './profile-name.css';

export default function ProfileNameCard({initialName='',editing=false,onSave,onLeave}:{initialName?:string;editing?:boolean;onSave:(name:string)=>Promise<void>;onLeave:()=>Promise<void>|void}){
  const [name,setName]=useState(initialName);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [leaving,setLeaving]=useState(false);
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy||leaving)return;
    const invalid=profileNameError(name);
    if(invalid){setMessage(invalid);return;}
    setBusy(true);setMessage('');
    try{await onSave(validProfileName(name)!);}
    catch(error){setMessage(error instanceof Error?error.message:'Could not save your name. Please try again.');}
    finally{setBusy(false);}
  }
  async function leave(){
    if(busy||leaving)return;
    setLeaving(true);setMessage('');
    try{await onLeave();}
    catch{setMessage('Could not continue. Please try again.');}
    finally{setLeaving(false);}
  }
  return <main className="roam-name-page"><section className="roam-name-card" aria-labelledby="roam-name-title">
    <div className="roam-name-art"><span className="roam-name-brand"><Compass size={23} aria-hidden="true"/> roam.</span><span className="roam-name-kicker">THE BEST TRIPS START WITH GOOD PEOPLE</span><strong>Adventure awaits.</strong></div>
    <div className="roam-name-content">
      <span className="roam-name-avatar"><UserRound size={28} aria-hidden="true"/></span>
      <h1 id="roam-name-title">{editing?'Make it yours.':'Nice to meet you!'}</h1>
      <p>{editing?'Update the name your travel crew sees.':'Before we take off, what should your travel crew call you?'}</p>
      <form onSubmit={save}>
        <label htmlFor="roam-profile-name">Your display name</label>
        <input id="roam-profile-name" name="displayName" autoComplete="name" placeholder="e.g. Alex Morgan" required maxLength={120} value={name} disabled={busy||leaving} onChange={event=>{setName(event.target.value);setMessage('');}} aria-describedby={message?"roam-name-hint roam-name-message":"roam-name-hint"} aria-invalid={Boolean(message)||undefined}/>
        <div className="roam-name-hint" id="roam-name-hint"><Users size={17} aria-hidden="true"/><span>This appears on your trip roster, chat, activity plans and shared expenses. Your email address is never used as your name.</span></div>
        {message&&<p className="roam-name-error" id="roam-name-message" role="alert">{message}</p>}
        <button className="roam-name-primary" type="submit" disabled={busy||leaving}>{busy?'Saving…':editing?'Save name':'Let’s go!'} <ArrowRight size={19}/></button>
      </form>
      <button type="button" className="roam-name-secondary" disabled={busy||leaving} onClick={()=>void leave()}>{editing?'Cancel':<><LogOut size={16}/> {leaving?'Signing out…':'Sign out'}</>}</button>
    </div>
  </section></main>;
}
