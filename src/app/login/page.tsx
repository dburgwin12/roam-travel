'use client';
import '../dashboard/dashboard.css';
import { FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AuthPasswordField from '@/components/AuthPasswordField';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import { CONFIRMATION_COOLDOWN_KEY, CONFIRMATION_COOLDOWN_MS, passwordConfirmationError, pathWithAuthDestination, remainingConfirmationSeconds, safeAuthDestination, signupCallbackUrl, validResendEmail } from '@/lib/auth-destination';

const confirmationNotice='If confirmation is needed, your request has been accepted. Check your inbox and Spam folder, and open the newest link in this same browser. Delivery may take a few minutes. If your email is already confirmed, sign in or reset your password instead.';
function isUnconfirmed(error:{code?:string;message?:string}) {
  return error.code==='email_not_confirmed'||/^email not confirmed\.?$/i.test(error.message??'');
}
export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation,setConfirmation]=useState('');
  const [createAccount, setCreateAccount] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending,setResending]=useState(false);
  const [confirmationRequested,setConfirmationRequested]=useState(false);
  const [cooldownUntil,setCooldownUntil]=useState(0);
  const [secondsLeft,setSecondsLeft]=useState(0);
  const actionPending=useRef(false);
  const mismatch=createAccount&&Boolean(confirmation)&&password!==confirmation;
  const blocked=busy||resending;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('reset') === 'success') {
      setMessage('Password updated. Sign in with your new password.');
    } else if (params.get('authError') === 'link') {
      setMessage('This link could not open a session. If your email is confirmed, sign in below. Otherwise request another confirmation link and open it in this same browser.');
      setConfirmationRequested(true);
    }
    try {
      const saved=Number(sessionStorage.getItem(CONFIRMATION_COOLDOWN_KEY)??0);
      if(remainingConfirmationSeconds(saved)>0)setCooldownUntil(saved);
    }catch{/* server rate limits are authoritative when storage is unavailable */}
  }, []);

  useEffect(()=>{
    if(!cooldownUntil)return;
    const update=()=>setSecondsLeft(remainingConfirmationSeconds(cooldownUntil));
    update();
    const timer=window.setInterval(update,1000);
    return()=>window.clearInterval(timer);
  },[cooldownUntil]);

  function startCooldown(){
    const until=Date.now()+CONFIRMATION_COOLDOWN_MS;
    setCooldownUntil(until);
    setSecondsLeft(60);
    try{sessionStorage.setItem(CONFIRMATION_COOLDOWN_KEY,String(until));}catch{/* browser storage may be disabled */}
  }
  function openPasswordRecovery() {
    const next = new URLSearchParams(window.location.search).get('next');
    router.push(pathWithAuthDestination('/forgot-password', next));
  }
  function callbackUrl(){
    return signupCallbackUrl(window.location.origin,new URLSearchParams(window.location.search).get('next'),process.env.NEXT_PUBLIC_VERCEL_ENV);
  }
  function changeMode(){
    setCreateAccount(current=>!current);
    setConfirmation('');
    setPassword('');
    setMessage('');
    setConfirmationRequested(false);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(actionPending.current)return;
    if(createAccount){
      const validation=passwordConfirmationError(password,confirmation);
      if(validation){setMessage(validation);return;}
      if(remainingConfirmationSeconds(cooldownUntil)>0){setMessage('Please wait before requesting another confirmation email.');return;}
    }
    const client = getSupabaseBrowserClient();
    if (!client) { setMessage('Supabase is not configured yet.'); return; }
    actionPending.current=true;setBusy(true);setMessage('');
    const next = safeAuthDestination(new URLSearchParams(window.location.search).get('next'));
    try{
      const { data, error } = createAccount
        ? await client.auth.signUp({ email:email.trim(), password, options: { emailRedirectTo: callbackUrl() } })
        : await client.auth.signInWithPassword({ email:email.trim(), password });
      if(error){
        if(isUnconfirmed(error)){
          setConfirmationRequested(true);
          setMessage('Your account needs email confirmation before you can sign in. Check your email or request a new confirmation link below.');
        }else if(createAccount&&(error.code==='user_already_exists'||error.code==='email_exists')){
          setConfirmationRequested(true);startCooldown();setPassword('');setConfirmation('');setMessage(confirmationNotice);
        }else if(error.status===429){
          if(createAccount)startCooldown();
          setMessage('Too many requests. Please wait a minute before trying again.');
        }else{
          setMessage(createAccount?error.message||'Account creation could not be completed. Please try again.':error.message||'Unable to sign in. Please try again.');
        }
        return;
      }
      if(createAccount&&!data.session){
        setConfirmationRequested(true);
        startCooldown();
        setPassword('');setConfirmation('');
        // Auth may deliberately obfuscate duplicate-account signups. Do not
        // claim that a new account or delivered email definitely exists.
        setMessage(confirmationNotice);
        return;
      }
      if(!data.session){setMessage('We could not open a session. Sign in again.');return;}
      router.push(next);router.refresh();
    }catch{
      setMessage('Authentication is temporarily unavailable. Please try again.');
    }finally{actionPending.current=false;setBusy(false);}
  }

  async function resendConfirmation(){
    if(actionPending.current||remainingConfirmationSeconds(cooldownUntil)>0)return;
    if(!validResendEmail(email)){setMessage('Enter your email address before requesting a confirmation link.');return;}
    const client=getSupabaseBrowserClient();
    if(!client){setMessage('Confirmation email is unavailable right now. Please try again later.');return;}
    actionPending.current=true;setResending(true);setMessage('');startCooldown();
    try{
      const {error}=await client.auth.resend({type:'signup',email:email.trim(),options:{emailRedirectTo:callbackUrl()}});
      if(error){
        setMessage(error.status===429?'Too many requests. Please wait before requesting another confirmation link.':'We could not request a confirmation link right now. If your email is already confirmed, sign in instead.');
        return;
      }
      setConfirmationRequested(true);
      setMessage(confirmationNotice);
    }catch{
      setMessage('We could not request a confirmation link right now. Please try again later.');
    }finally{actionPending.current=false;setResending(false);}
  }

  return <main className="authpage"><div className="authcard">
    <Link className="brand" href="/">✳ roam.</Link>
    <h1>{createAccount ? 'Join the adventure.' : 'Welcome back.'}</h1>
    <p>Plan unforgettable group trips, together.</p>
    <form onSubmit={submit}>
      <label htmlFor="email">Email address</label>
      <input id="email" type="email" required value={email} disabled={blocked} onChange={event => setEmail(event.target.value)} autoComplete="email" />
      <AuthPasswordField key={createAccount?'signup':'signin'} id="password" label="Password" value={password} onChange={setPassword} disabled={blocked} autoComplete={createAccount?'new-password':'current-password'} minLength={6}/>
      {createAccount&&<>
        <AuthPasswordField id="confirmationPassword" label="Confirm password" value={confirmation} onChange={setConfirmation} disabled={blocked} minLength={6} autoComplete="new-password" invalid={mismatch} describedBy={mismatch?'password-mismatch':undefined}/>
        {mismatch&&<p className="auth-field-error" id="password-mismatch" role="status">Your passwords do not match.</p>}
      </>}
      <button className="primary" disabled={blocked||mismatch||(createAccount&&secondsLeft>0)} type="submit">{busy ? 'Please wait…' : createAccount ? 'Create account' : 'Sign in'}</button>
    </form>
    {message && <p role="status" aria-live="polite">{message}</p>}
    {(!createAccount||confirmationRequested) && <button className="textbutton" type="button" disabled={blocked} onClick={openPasswordRecovery}>Forgot password?</button>}
    <button className="textbutton" type="button" disabled={blocked} onClick={changeMode}>
      {createAccount ? 'Already have an account? Sign in' : 'New to Roam? Create an account'}
    </button>
    <div className="auth-resend">
      <p>Still waiting for your confirmation email?</p>
      <button type="button" className="textbutton" disabled={blocked||secondsLeft>0} onClick={()=>void resendConfirmation()}>{resending?'Requesting…':secondsLeft>0?'Resend in '+secondsLeft+'s':'Resend confirmation email'}</button>
    </div>
  </div></main>;
}
