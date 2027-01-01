'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { changeMemberRole, getTripMembers } from '@/lib/trips';
import type { TripMember } from '@/types/trips';

interface Props { client: SupabaseClient; tripId: string; isOwner: boolean; }

export default function TripMembers({ client, tripId, isOwner }: Props) {
  const [members, setMembers] = useState<TripMember[]>([]);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    getTripMembers(client, tripId).then(items => {
      if (active) setMembers(items);
    }).catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [client, tripId]);

  async function changeRole(member: TripMember, role: 'member' | 'co_organizer') {
    try {
      await changeMemberRole(client, tripId, member.user_id, role);
      setMembers(current => current.map(item => item.user_id === member.user_id ? { ...item, role } : item));
      setMessage('Role updated.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update role.');
    }
  }

  return <section className="panel">
    <h2>Travel crew</h2>
    <p>Only the trip owner can change roles.</p>
    {members.length === 0 && <p>No members have joined yet.</p>}
    {members.map(member => <div className="listentry" key={member.user_id}>
      <strong>Traveler {member.user_id.slice(0, 8)}</strong>
      {isOwner ? <select aria-label="Member role" value={member.role} onChange={event => void changeRole(member, event.target.value as 'member' | 'co_organizer')}>
        <option value="member">Member</option>
        <option value="co_organizer">Co-organizer</option>
      </select> : <span className="status">{member.role.replace('_', '-')}</span>}
    </div>)}
    {message && <p role="status">{message}</p>}
  </section>;
}
