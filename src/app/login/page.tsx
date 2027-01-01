'use client';
import '../dashboard/dashboard.css';
import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import { safeAuthDestination } from '@/lib/auth-destination';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [createAccount, setCreateAccount] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const client = getSupabaseBrowserClient();
    if (!client) { setMessage('Supabase is not configured yet.'); return; }
    setBusy(true);
    setMessage('');
    const next = safeAuthDestination(new URLSearchParams(window.location.search).get('next'));
    const callback = new URL('/auth/callback', window.location.origin);
    callback.searchParams.set('next', next);
    const { data, error } = createAccount
      ? await client.auth.signUp({ email, password, options: { emailRedirectTo: callback.toString() } })
      : await client.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) { setMessage(error.message); return; }
    if (createAccount && !data.session) {
      setMessage('Check your email to confirm your account, then sign in.');
      return;
    }
    router.push(next);
    router.refresh();
  }

  return <main className="authpage"><div className="authcard">
    <Link className="brand" href="/">✳ roam.</Link>
    <h1>{createAccount ? 'Join the adventure.' : 'Welcome back.'}</h1>
    <p>Plan unforgettable group trips, together.</p>
    <form onSubmit={submit}>
      <label htmlFor="email">Email address</label>
      <input id="email" type="email" required value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" />
      <label htmlFor="password">Password</label>
      <input id="password" type="password" required minLength={6} value={password} onChange={event => setPassword(event.target.value)} autoComplete={createAccount ? 'new-password' : 'current-password'} />
      <button className="primary" disabled={busy} type="submit">{busy ? 'Please wait…' : createAccount ? 'Create account' : 'Sign in'}</button>
    </form>
    {message && <p role="status">{message}</p>}
    <button className="textbutton" onClick={() => {setCreateAccount(!createAccount);setMessage('');}}>
      {createAccount ? 'Already have an account? Sign in' : 'New to Roam? Create an account'}
    </button>
  </div></main>;
}
