'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import { acceptInvitation } from '@/lib/invitations';
import '../../dashboard/dashboard.css';

export default function AcceptInvitationPage() {
  const { invitationId } = useParams<{ invitationId: string }>();
  const router = useRouter();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function joinTrip() {
    const client = getSupabaseBrowserClient();
    if (!client) { setMessage('Supabase is not configured.'); return; }
    setBusy(true);
    const { data } = await client.auth.getUser();
    if (!data.user) {
      setMessage('Sign in with the email address that received the invitation to continue.');
      setBusy(false);
      return;
    }
    try {
      const tripId = await acceptInvitation(client, invitationId, data.user.id);
      router.push(`/trips/${tripId}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not join this trip.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="authpage"><section className="authcard">
    <Link className="brand" href="/">✳ roam.</Link>
    <h1>You&apos;re invited.</h1>
    <p>Join your crew&apos;s trip using the verified email address your organizer invited.</p>
    <button className="primary" onClick={joinTrip} disabled={busy}>{busy ? 'Joining…' : 'Join group trip'}</button>
    {message && <p role="status">{message}</p>}
    <p><Link href={`/login?next=${encodeURIComponent(`/invite/${invitationId}`)}`}>Sign in or create an account</Link></p>
  </section></main>;
}
