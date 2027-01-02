'use client';

import '../dashboard/dashboard.css';
import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import AuthPasswordField from '@/components/AuthPasswordField';
import { useRouter } from 'next/navigation';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import { pathWithAuthDestination, safeAuthDestination } from '@/lib/auth-destination';

export default function ResetPasswordPage() {
  const router = useRouter();
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [updated, setUpdated] = useState(false);
  const [next, setNext] = useState('/dashboard');

  useEffect(() => {
    let active = true;
    setNext(safeAuthDestination(new URLSearchParams(window.location.search).get('next')));
    async function verifySession() {
      try {
        const client = getSupabaseBrowserClient();
        if (!client) return;
        const { data, error } = await client.auth.getUser();
        if (active && !error && data.user?.email) setAccountEmail(data.user.email);
      } catch {
        // The missing-session state below offers a fresh reset link.
      } finally {
        if (active) setChecking(false);
      }
    }
    void verifySession();
    return () => { active = false; };
  }, []);

  async function signOutAndReturn() {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    setBusy(true);
    try {
      // Revoke other refresh sessions and require a fresh password sign-in.
      const { error } = await client.auth.signOut({ scope: 'global' });
      if (error) {
        setMessage('Your password was updated, but we could not sign you out automatically. Please try signing out again.');
        return;
      }
      const loginPath = pathWithAuthDestination('/login', next);
      router.replace(`${loginPath}&reset=success`);
      router.refresh();
    } catch {
      setMessage('Your password was updated, but we could not sign you out automatically. Please try signing out again.');
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 8) {
      setMessage('Choose a password with at least 8 characters.');
      return;
    }
    if (password !== confirmation) {
      setMessage('Your passwords do not match.');
      return;
    }

    const client = getSupabaseBrowserClient();
    if (!client || !accountEmail) return;
    setBusy(true);
    setMessage('');
    try {
      const { data, error: sessionError } = await client.auth.getUser();
      if (sessionError || data.user?.email !== accountEmail) {
        setAccountEmail(null);
        setMessage('Your recovery session has expired or changed. Request a new link.');
        return;
      }

      const { error } = await client.auth.updateUser({ password });
      if (error) {
        setMessage(error.message || 'We could not update your password. Please try again.');
        return;
      }

      setPassword('');
      setConfirmation('');
      setUpdated(true);
      await signOutAndReturn();
    } catch {
      setMessage('Something went wrong. Sign in again or request a new reset link before retrying.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="authpage"><div className="authcard">
    <Link className="brand" href="/">✳ roam.</Link>
    <h1>Choose a new password.</h1>
    {checking ? <p role="status">Verifying your secure recovery session…</p> : !accountEmail ? <>
      <p role="status">Your recovery session is unavailable. Request a new reset link and open it in this same browser.</p>
      <Link className="primary authlink" href={pathWithAuthDestination('/forgot-password', next)}>Request another link</Link>
    </> : updated ? <>
      <p role="status">{message || 'Your password has been updated.'}</p>
      <button className="primary" type="button" disabled={busy} onClick={() => void signOutAndReturn()}>{busy ? 'Signing out…' : 'Sign out and continue'}</button>
    </> : <>
      <p>Updating the password for <strong className="account-email">{accountEmail}</strong>.</p>
      <form onSubmit={savePassword}>
        <AuthPasswordField id="newPassword" label="New password" value={password} onChange={setPassword} minLength={8} disabled={busy} autoComplete="new-password"/>
        <AuthPasswordField id="confirmPassword" label="Confirm new password" value={confirmation} onChange={setConfirmation} minLength={8} disabled={busy} autoComplete="new-password" invalid={Boolean(confirmation)&&password!==confirmation} describedBy={confirmation&&password!==confirmation?'reset-mismatch':undefined}/>
        {confirmation&&password!==confirmation&&<p className="auth-field-error" id="reset-mismatch" role="status">Your passwords do not match.</p>}
        <button className="primary" type="submit" disabled={busy||(Boolean(confirmation)&&password!==confirmation)}>{busy ? 'Updating…' : 'Update password'}</button>
      </form>
      {message && <p role="status">{message}</p>}
    </>}
    {!updated && <Link className="textbutton authlink" href={pathWithAuthDestination('/login', next)}>Cancel and go to sign in</Link>}
  </div></main>;
}
