'use client';
import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import './auth-password-field.css';

interface Props {
  id:string; label:string; value:string; onChange:(value:string)=>void;
  autoComplete:'current-password'|'new-password'; minLength?:number;
  disabled?:boolean; invalid?:boolean; describedBy?:string;
}
export default function AuthPasswordField({id,label,value,onChange,autoComplete,minLength,disabled=false,invalid=false,describedBy}:Props){
  const [visible,setVisible]=useState(false);
  return <div className="auth-password-field">
    <label htmlFor={id}>{label}</label>
    <div className="auth-password-input">
      <input id={id} type={visible?'text':'password'} value={value} required minLength={minLength} autoComplete={autoComplete} disabled={disabled} aria-invalid={invalid||undefined} aria-describedby={describedBy} onChange={event=>onChange(event.target.value)}/>
      <button type="button" disabled={disabled} className="auth-password-toggle" aria-label={visible?'Hide '+label.toLowerCase():'Show '+label.toLowerCase()} aria-pressed={visible} aria-controls={id} onClick={()=>setVisible(current=>!current)}>{visible?<EyeOff size={20} aria-hidden="true"/>:<Eye size={20} aria-hidden="true"/>}</button>
    </div>
  </div>;
}
