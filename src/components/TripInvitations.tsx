'use client';
import { FormEvent, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getTripInvitations, inviteTraveler, revokeInvitation, type TripInvitation } from '@/lib/invitations';

interface TripInvitationsProps {
  client: SupabaseClient;
  tripId: string;
  ownerId: string;
}

export default function TripInvitations({ client, tripId, ownerId }: TripInvitationsProps) {
  const [email, setEmail] = useState('');
  const [invitations, setInvitations] = useState<TripInvitation[]>([]);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    getTripInvitations(client, tripId).then(items => {
      if (active) setInvitations(items);
    }).catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [client, tripId]);

  async function addInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    try {
      const invitation = await inviteTraveler(client, tripId, ownerId, email);
      setInvitations(current => [...current, invitation]);
      setEmail('');
      setMessage('Invitation created. Copy the link and send it to the invited email address.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not create invitation.');
    }
  }

  async function revoke(invitation: TripInvitation) {
    try {
      await revokeInvitation(client, invitation.id);
      setInvitations(current => current.map(item => item.id === invitation.id ? { ...item, revoked_at: new Date().toISOString() } : item));
      setMessage('Invitation revoked.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not revoke invitation.');
    }
  }

  return <section className="panel">
    <h2>Invite your crew</h2>
    <p>Invitations are tied to a specific email address and expire after 14 days.</p>
    <form onSubmit={addInvitation}>
      <label htmlFor="inviteEmail">Traveler email</label>
      <input id="inviteEmail" type="email" required value={email} onChange={event => setEmail(event.target.value)} placeholder="friend@example.com" />
      <button className="primary">Create invitation</button>
    </form>
    {message && <p role="status">{message}</p>}
    {invitations.filter(invite => !invite.revoked_at).map(invite =>
      <div className="listentry" key={invite.id}>
        <strong>{invite.email}</strong>
        <button onClick={async () => {
          const link = `${window.location.origin}/invite/${invite.id}`;
          try { await navigator.clipboard.writeText(link); setMessage('Invitation link copied.'); }
          catch { setMessage(link); }
        }}>Copy invitation link</button>
        <button onClick={() => void revoke(invite)}>Revoke link</button>
      </div>
    )}
  </section>;
}
