'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { changeMemberRole, getTripMembers, getActivityRoster, removeTripMember } from '@/lib/trips';
import {validProfileName} from '@/lib/profile-name-core';
import type { TripMember } from '@/types/trips';

interface Props { client: SupabaseClient; tripId: string; isOwner: boolean; }

export default function TripMembers({ client, tripId, isOwner }: Props) {
  const [names,setNames]=useState<Record<string,string>>({});
  const [members, setMembers] = useState<TripMember[]>([]);
  const [message, setMessage] = useState('');
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getTripMembers(client, tripId).then(items => {
      if (active) setMembers(items);
    }).catch(error => { if (active) setMessage(error.message); });
    getActivityRoster(client,tripId).then(people=>{if(active)setNames(Object.fromEntries(people.flatMap(person=>{const name=validProfileName(person.display_name);return name?[[person.user_id,name]]:[];})));}).catch(()=>{/* Member IDs remain available as a neutral fallback. */});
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

  async function removeMember(member: TripMember) {
    try {
      await removeTripMember(client, tripId, member.user_id);
      setMembers(current => current.filter(item => item.user_id !== member.user_id));
      setPendingRemoval(null);
      setMessage('Member removed and their old invitation revoked.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not remove member.');
    }
  }

  return <section className="panel">
    <h2>Travel crew</h2>
    <p>Only the trip owner can change roles.</p>
    {members.length === 0 && <p>No members have joined yet.</p>}
    {members.map(member => <div className="listentry" key={member.user_id}>
      <strong>{names[member.user_id]||'Traveler '+member.user_id.slice(0,8)}</strong>
      {isOwner ? <select aria-label="Member role" value={member.role} onChange={event => void changeRole(member, event.target.value as 'member' | 'co_organizer')}>
        <option value="member">Member</option>
        <option value="co_organizer">Co-organizer</option>
      </select> : <span className="status">{member.role.replace('_', '-')}</span>}
      {isOwner && member.role === 'member' && (pendingRemoval === member.user_id
        ? <div><p>Remove access to this trip?</p><button onClick={() => void removeMember(member)}>Confirm removal</button><button onClick={() => setPendingRemoval(null)}>Cancel</button></div>
        : <button onClick={() => setPendingRemoval(member.user_id)}>Remove member</button>)}
    </div>)}
    {message && <p role="status">{message}</p>}
  </section>;
}
