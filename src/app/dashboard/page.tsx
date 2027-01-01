'use client';
import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import { getMyTrips } from '@/lib/trips';
import type { GroupTrip } from '@/types/trips';

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [trips, setTrips] = useState<GroupTrip[]>([]);
  const [title, setTitle] = useState('Cartagena 2027');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const client = getSupabaseBrowserClient();

  useEffect(() => {
    if (!client) { setMessage('Supabase environment variables are missing.'); setLoading(false); return; }
    let active = true;
    async function load() {
      const { data, error } = await client!.auth.getUser();
      if (!active) return;
      if (error || !data.user) { router.replace('/login'); return; }
      setUser(data.user);
      try { setTrips(await getMyTrips(client!, data.user.id)); }
      catch (error) { setMessage(error instanceof Error ? error.message : 'Could not load trips.'); }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [client, router]);

  async function createTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !user || !title.trim()) return;
    setMessage('');
    // Profiles are created by the database on signup; this also supports older accounts.
    const { error: profileError } = await client.from('profiles').upsert({ id: user.id }, { onConflict: 'id', ignoreDuplicates: true });
    if (profileError) { setMessage(profileError.message); return; }
    const { data, error } = await client.from('trips')
      .insert({ owner_id: user.id, title: title.trim(), destination: 'Cartagena, Colombia' })
      .select('*').single();
    if (error) { setMessage(error.message); return; }
    setTrips(current => [data, ...current]);
    setTitle('');
  }

  async function signOut() {
    await client?.auth.signOut();
    router.push('/login');
  }

  if (loading) return <main className="dashboard container"><p>Loading your trips…</p></main>;
  return <main className="dashboard container">
    <div className="dashboardnav"><Link className="brand" href="/">✳ roam.</Link><button onClick={signOut}>Sign out</button></div>
    <span className="kicker">YOUR TRAVEL SPACE</span><h1>Where to next?</h1>
    <p>Trips you create or join will appear here automatically.</p>
    <div className="dashboardgrid">
      <section className="panel"><h2>Your trips</h2>{trips.length ? trips.map(trip =>
        <Link className="triplink" key={trip.id} href={`/trips/${trip.id}`}><strong>{trip.title}</strong><span>{trip.destination} →</span></Link>
      ) : <p>You haven&apos;t joined a trip yet. Create one to get started.</p>}</section>
      <section className="panel"><h2>Create a group trip</h2>
        <form onSubmit={createTrip}><label htmlFor="triptitle">Trip name</label><input id="triptitle" value={title} required onChange={event => setTitle(event.target.value)} /><button className="primary">Create trip</button></form>
        {message && <p role="status">{message}</p>}
      </section>
    </div>
  </main>;
}
