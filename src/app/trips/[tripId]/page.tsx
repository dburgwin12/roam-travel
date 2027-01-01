'use client';
import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import TripInvitations from '@/components/TripInvitations';
import TripMembers from '@/components/TripMembers';
import PersonalBookings from '@/components/PersonalBookings';
import TripSettings from '@/components/TripSettings';
import { getTripSuggestions, reviewActivity, suggestActivity, voteOnActivity } from '@/lib/trips';
import { getTripAccommodations, reviewAccommodation, suggestAccommodation } from '@/lib/accommodations';
import type { ActivitySuggestion, GroupTrip, TripRole, VoteChoice } from '@/types/trips';
import type { TripAccommodation } from '@/types/accommodations';

export default function TripPage() {
  const params = useParams<{ tripId: string }>();
  const router = useRouter();
  const client = getSupabaseBrowserClient();
  const [user, setUser] = useState<User | null>(null);
  const [trip, setTrip] = useState<GroupTrip | null>(null);
  const [role, setRole] = useState<TripRole>('member');
  const [suggestions, setSuggestions] = useState<ActivitySuggestion[]>([]);
  const [accommodations, setAccommodations] = useState<TripAccommodation[]>([]);
  const [activity, setActivity] = useState('');
  const [propertyName, setPropertyName] = useState('');
  const [propertyUrl, setPropertyUrl] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const canApprove = role === 'owner' || role === 'co_organizer';

  async function refreshData() {
    if (!client) return;
    const [activities, stays] = await Promise.all([
      getTripSuggestions(client, params.tripId),
      getTripAccommodations(client, params.tripId)
    ]);
    setSuggestions(activities);
    setAccommodations(stays);
  }

  useEffect(() => {
    if (!client) { setMessage('Supabase is not configured.'); setLoading(false); return; }
    let active = true;
    async function load() {
      const { data: auth } = await client!.auth.getUser();
      if (!active) return;
      if (!auth.user) { router.replace('/login'); return; }
      setUser(auth.user);
      const { data: tripData, error } = await client!.from('trips').select('*').eq('id', params.tripId).single();
      if (error || !tripData) { setMessage('Trip not found or you do not have access.'); setLoading(false); return; }
      setTrip(tripData);
      if (tripData.owner_id === auth.user.id) setRole('owner');
      else {
        const { data: membership } = await client!.from('trip_members').select('role').eq('trip_id', params.tripId).eq('user_id', auth.user.id).single();
        setRole(membership?.role === 'co_organizer' ? 'co_organizer' : 'member');
      }
      try { await refreshData(); } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not load trip details.'); }
      if (active) setLoading(false);
    }
    void load();
    return () => { active = false; };
  // The trip id determines which data is loaded.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.tripId, router]);

  async function runAction(action: () => Promise<unknown>) {
    setMessage('');
    try { await action(); await refreshData(); return true; }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Something went wrong.'); return false; }
  }

  async function addActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !user) return;
    if (await runAction(() => suggestActivity(client, params.tripId, user.id, activity))) setActivity('');
  }

  async function addAccommodation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !user) return;
    if (await runAction(() => suggestAccommodation(client, params.tripId, user.id, { name: propertyName, listingUrl: propertyUrl }))) {
      setPropertyName('');
      setPropertyUrl('');
    }
  }

  if (loading) return <main className="dashboard container">Loading trip…</main>;
  if (!trip) return <main className="dashboard container"><Link href="/dashboard">← Dashboard</Link><p>{message}</p></main>;
  return <main className="dashboard container">
    <div className="dashboardnav"><Link className="brand" href="/dashboard">✳ roam.</Link><Link href="/dashboard">← All trips</Link></div>
    <span className="kicker">{role.replace('_', '-').toUpperCase()} · GROUP TRIP</span>
    <h1>{trip.title}</h1><p>{trip.destination} · Collaborate on your next adventure.</p>
    {message && <p role="status" className="notice">{message}</p>}
    <div className="dashboardgrid">
      <section className="panel"><h2>Suggest an activity</h2>
        <form onSubmit={addActivity}><label htmlFor="activity">What should we do?</label><input id="activity" required value={activity} onChange={event => setActivity(event.target.value)} placeholder="Rosario Islands boat tour" /><button className="primary">Submit suggestion</button></form>
        <h3>Group suggestions &amp; itinerary</h3>
        {suggestions.length === 0 && <p>No suggestions yet. Be the first!</p>}
        {suggestions.map(item => <article className="listentry" key={item.id}><strong>{item.title}</strong><span className="status">{item.status}</span>
          <p className="status" aria-label="Group votes">{(['yes', 'maybe', 'no'] as VoteChoice[]).map(choice => `${choice}: ${(item.experience_votes ?? []).filter(vote => vote.choice === choice).length}`).join(' · ')}</p>
          {item.status === 'suggested' && <div className="actions">
            {(['yes','maybe','no'] as VoteChoice[]).map(choice => <button key={choice} aria-pressed={item.experience_votes?.some(vote => vote.user_id === user?.id && vote.choice === choice) ?? false} onClick={() => client && user && runAction(() => voteOnActivity(client, item.id, user.id, choice))}>{choice === 'yes' ? "I'm in" : choice === 'no' ? 'Pass' : 'Maybe'}</button>)}
            {canApprove && <><button onClick={() => client && runAction(() => reviewActivity(client, item.id, 'approved'))}>Approve</button><button onClick={() => client && runAction(() => reviewActivity(client, item.id, 'rejected'))}>Reject</button></>}
          </div>}
        </article>)}
      </section>
      <section className="panel"><h2>Group accommodation</h2>
        <form onSubmit={addAccommodation}><label htmlFor="property">Property name</label><input id="property" required value={propertyName} onChange={event => setPropertyName(event.target.value)} placeholder="Cartagena villa" />
        <label htmlFor="listing">Airbnb listing URL (optional)</label><input id="listing" type="url" value={propertyUrl} onChange={event => setPropertyUrl(event.target.value)} placeholder="https://www.airbnb.com/rooms/..." />
        <button className="primary">Suggest accommodation</button></form>
        <h3>Properties</h3>{accommodations.length === 0 && <p>No properties suggested yet.</p>}
        {accommodations.map(stay => <article className="listentry" key={stay.id}><strong>{stay.name}</strong><span className="status">{stay.status}</span>
          {stay.listing_url && <p><a href={stay.listing_url} target="_blank" rel="noopener noreferrer">View Airbnb listing ↗</a></p>}
          {canApprove && stay.status === 'suggested' && <div className="actions">
            <button onClick={() => client && runAction(() => reviewAccommodation(client, stay.id, 'confirmed'))}>Confirm stay</button>
            <button onClick={() => client && runAction(() => reviewAccommodation(client, stay.id, 'rejected'))}>Reject</button>
          </div>}
        </article>)}
      </section>
    </div>
    {client && user && <div className="dashboardgrid"><TripMembers client={client} tripId={params.tripId} isOwner={role === "owner"}/><PersonalBookings client={client} tripId={params.tripId} userId={user.id}/></div>}
    {role === "owner" && client && <div style={{marginTop:24}}><TripSettings client={client} trip={trip} onSaved={setTrip}/></div>}
    {role === "owner" && client && user && <div style={{marginTop:24}}><TripInvitations client={client} tripId={params.tripId} ownerId={user.id}/></div>}
  </main>;
}
