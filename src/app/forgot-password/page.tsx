'use client';

import '../dashboard/dashboard.css';
import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import { pathWithAuthDestination, safeAuthDestination } from '@/lib/auth-destination';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState('/dashboard');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNext(safeAuthDestination(params.get('next')));
    if (params.get('authError') === 'link') {
      setMessage('This reset link is invalid or expired. Request a new link and open it in this same browser.');
    }
  }, []);

  async function requestPasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const client = getSupabaseBrowserClient();
    if (!client) {
      setMessage('Password recovery is unavailable right now. Please try again later.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const callback = new URL('/auth/callback', window.location.origin);
      callback.searchParams.set('next', '/reset-password');
      callback.searchParams.set('returnTo', next);

      const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: callback.toString(),
      });
      if (error) {
        setMessage(error.status === 429
          ? 'Please wait a minute before requesting another link.'
          : 'We could not request a reset link right now. Please try again later.');
        return;
      }

      // Give the same response regardless of whether an account exists.
      setMessage('If an account exists for this email, we sent a reset link. Check your inbox and Spam folder, and open the newest link in this same browser.');
    } catch {
      setMessage('Password recovery is temporarily unavailable. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="authpage"><div className="authcard">
    <Link className="brand" href="/">✳ roam.</Link>
    <h1>Forgot your password?</h1>
    <p>We&apos;ll send you a secure link to choose a new password.</p>
    <form onSubmit={requestPasswordReset}>
      <label htmlFor="recoveryEmail">Email address</label>
      <input id="recoveryEmail" type="email" required value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" />
      <button className="primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
    </form>
    {message && <p role="status">{message}</p>}
    <Link className="textbutton authlink" href={pathWithAuthDestination('/login', next)}>Back to sign in</Link>
  </div></main>;
}
