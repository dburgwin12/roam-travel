'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, CalendarDays, Compass, LogOut, MapPin, Plus, Users, Luggage, Sparkles } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { clearDevicePushOnSignOut } from '@/lib/push-notifications';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import { getMyTrips } from '@/lib/trips';
import type { GroupTrip } from '@/types/trips';
import './dashboard-home.css';

function formatDate(date: string): string {
  const parsed = new Date(date + 'T00:00:00');
  return Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function tripDates(trip: GroupTrip): string {
  if (trip.start_date && trip.end_date) return `${formatDate(trip.start_date)} – ${formatDate(trip.end_date)}`;
  if (trip.start_date) return `From ${formatDate(trip.start_date)}`;
  return 'Dates to be decided';
}

function isCartagena(destination: string): boolean {
  return /cartagena/i.test(destination);
}

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [trips, setTrips] = useState<GroupTrip[]>([]);
  const [title, setTitle] = useState('Cartagena 2027');
  const [destination, setDestination] = useState('Cartagena, Colombia');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [message, setMessage] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const client = getSupabaseBrowserClient();

  useEffect(() => {
    if (!client) { setLoadError('Roam is not connected to its travel database.'); setLoading(false); return; }
    let active = true;
    async function load() {
      const { data, error } = await client!.auth.getUser();
      if (!active) return;
      if (error || !data.user) { router.replace('/login'); return; }
      setUser(data.user);
      try {
        const result = await getMyTrips(client!, data.user.id);
        if (active) setTrips(result);
      }
      catch (error) { if (active) setLoadError(error instanceof Error ? error.message : 'Could not load trips.'); }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [client, router]);

  async function createTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !user || !title.trim() || !destination.trim() || creating) return;
    setMessage('');
    if (startDate && endDate && endDate < startDate) {
      setMessage('Choose an end date on or after the start date.');
      return;
    }
    setCreating(true);
    try {
      // Profiles are created by the database on signup; this also supports older accounts.
      const { error: profileError } = await client.from('profiles').upsert({ id: user.id }, { onConflict: 'id', ignoreDuplicates: true });
      if (profileError) throw profileError;
      const { data, error } = await client.from('trips')
        .insert({ owner_id: user.id, title: title.trim(), destination: destination.trim(), start_date: startDate || null, end_date: endDate || null })
        .select('*').single();
      if (error) throw error;
      setTrips(current => [data, ...current]);
      setTitle('');
      setStartDate('');
      setEndDate('');
      setMessage('Your trip is ready! Open it to invite your crew and start planning.');
    } catch (error) {
      setMessage(error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Could not create your trip. Try again.');
    } finally { setCreating(false); }
  }

  async function signOut() {
    if (signingOut || !client) return;
    setSigningOut(true);
    try {
      if(user)await clearDevicePushOnSignOut(client,user.id);
      const { error } = await client.auth.signOut();
      if (error) throw error;
      router.push('/login');
    } catch {
      setSigningOut(false);
      setLoadError('Could not sign out. Please try again.');
    }
  }

  if (loading) {
    return <main className="roam-home"><div className="rh-loading" role="status"><Compass size={28} /><strong>Getting your travel space ready…</strong></div></main>;
  }

  const featuredTrip = trips.find(trip => trip.start_date && (!trip.end_date || trip.end_date >= new Date().toISOString().slice(0, 10))) ?? trips[0];
  const hostedTrips = trips.filter(trip => trip.owner_id === user?.id).length;
  const name = typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name.trim().split(/\s+/)[0] : '';

  return <main className="roam-home">
    <header className="rh-topbar">
      <div className="rh-shell rh-nav">
        <Link className="rh-brand" href="/dashboard" aria-label="Roam home">
          <span className="rh-mark"><Compass size={22} strokeWidth={2.1}/></span>
          <span>roam<span>.</span><small>YOUR GROUP TRAVEL SPACE</small></span>
        </Link>
        <div className="rh-nav-actions">
          <a className="rh-nav-create" href="#create-trip"><Plus size={17}/> <span>New trip</span></a>
          {user && <button type="button" className="rh-signout" onClick={signOut} disabled={signingOut}><LogOut size={17}/><span>{signingOut ? 'Signing out…' : 'Sign out'}</span></button>}
        </div>
      </div>
    </header>

    <div className="rh-shell rh-content">
      <div className="rh-greeting">
        <div>
          <div className="rh-kicker"><Sparkles size={14}/> YOUR TRAVEL SPACE</div>
          <h1>{name ? `Welcome, ${name}.` : 'Where to next?'}</h1>
          <p>Good places. Great people. Unforgettable stories.</p>
        </div>
        <div className="rh-date-label"><Compass size={18}/> THE WORLD IS WAITING</div>
      </div>

      {loadError && <p className="rh-notice" role="alert">{loadError}</p>}

      <section className={`rh-hero ${!featuredTrip || isCartagena(featuredTrip.destination) ? 'rh-hero-coast' : 'rh-hero-world'}`} aria-labelledby="rh-hero-heading">
        <div className="rh-hero-top">
          <span className="rh-hero-badge"><Users size={15}/>{featuredTrip ? 'YOUR GROUP GETAWAY' : 'A NEW ADVENTURE'}</span>
          {(!featuredTrip || isCartagena(featuredTrip.destination)) && <span className="rh-hero-credit">Cartagena street · Wikimedia Commons</span>}
        </div>
        <div className="rh-hero-content">
          <div>
            <p className="rh-hero-label">{featuredTrip ? 'Open your travel plans' : 'Start something memorable'}</p>
            <h2 id="rh-hero-heading">{featuredTrip?.title || 'Your next adventure awaits.'}</h2>
            <div className="rh-hero-meta">
              {featuredTrip ? <><span><MapPin size={17}/>{featuredTrip.destination || 'Destination to decide'}</span><span><CalendarDays size={17}/>{tripDates(featuredTrip)}</span></> : <span>Build a shared itinerary, find amazing stays, and bring your favorite people along.</span>}
            </div>
          </div>
          {featuredTrip ? <Link className="rh-hero-button" href={`/trips/${featuredTrip.id}`}>Open trip <ArrowRight size={18}/></Link> : <a className="rh-hero-button" href="#create-trip">Plan your first trip <ArrowRight size={18}/></a>}
        </div>
      </section>

      <section className="rh-stats" aria-label="Your trip overview">
        <article><span className="rh-stat-icon"><Luggage size={23}/></span><div><span>My trips</span><strong>{trips.length}</strong></div></article>
        <article><span className="rh-stat-icon"><Compass size={23}/></span><div><span>Trips I organize</span><strong>{hostedTrips}</strong></div></article>
        <article><span className="rh-stat-icon"><Users size={23}/></span><div><span>Trips I joined</span><strong>{trips.length - hostedTrips}</strong></div></article>
      </section>

      <div className="rh-workspace">
        <section className="rh-trips" aria-labelledby="rh-trips-heading">
          <div className="rh-section-head">
            <div><div className="rh-kicker">THE GOOD PART</div><h2 id="rh-trips-heading">Your trips</h2><p>All the adventures you’re planning with your people.</p></div>
            <a className="rh-secondary" href="#create-trip"><Plus size={16}/> New trip</a>
          </div>
          {trips.length ? <div className="rh-trip-grid">
            {trips.map(trip => <Link className="rh-trip-card" key={trip.id} href={`/trips/${trip.id}`}>
              <div className={`rh-trip-art ${isCartagena(trip.destination) ? 'rh-trip-coast' : 'rh-trip-world'}`}>
                <span className="rh-trip-badge">{trip.owner_id === user?.id ? 'Organizer' : 'Crew member'}</span>
                {!isCartagena(trip.destination) && <Compass size={42} strokeWidth={1} className="rh-trip-compass"/>}
              </div>
              <div className="rh-trip-card-content">
                <h3>{trip.title}</h3>
                <div className="rh-card-detail"><MapPin size={15}/>{trip.destination || 'Destination to decide'}</div>
                <div className="rh-card-detail"><CalendarDays size={15}/>{tripDates(trip)}</div>
                <div className="rh-trip-card-footer"><span>Explore your trip</span><ArrowRight size={18}/></div>
              </div>
            </Link>)}
          </div> : <div className="rh-empty">
            <span className="rh-empty-icon"><Luggage size={32} strokeWidth={1.5}/></span>
            <h3>{loadError ? 'Your trips could not be loaded.' : 'Make room for your first adventure.'}</h3>
            <p>{loadError ? 'Refresh the page to try again.' : 'Create a trip to bring your friends, accommodations and experiences into one space. Trips you are invited to will show up here too.'}</p>
            {!loadError && <a className="rh-primary" href="#create-trip"><Plus size={17}/> Create a trip</a>}
          </div>}
        </section>

        <section className="rh-create" id="create-trip" aria-labelledby="rh-create-heading">
          <span className="rh-create-icon"><Plus size={23}/></span>
          <div className="rh-kicker">LET&apos;S GO SOMEWHERE</div>
          <h2 id="rh-create-heading">Create a group trip</h2>
          <p>Give your getaway a name and a destination. You can add more details later.</p>
          <form onSubmit={createTrip}>
            <label htmlFor="triptitle">Trip name</label>
            <input id="triptitle" value={title} required maxLength={200} onChange={event => setTitle(event.target.value)} placeholder="Cartagena 2027" />
            <label htmlFor="destination">Destination</label>
            <input id="destination" value={destination} required maxLength={200} onChange={event => setDestination(event.target.value)} placeholder="City, country" />
            <div className="rh-date-row">
              <div><label htmlFor="tripstart">Start date <span>(optional)</span></label><input type="date" id="tripstart" value={startDate} onChange={event => setStartDate(event.target.value)}/></div>
              <div><label htmlFor="tripend">End date <span>(optional)</span></label><input type="date" id="tripend" value={endDate} min={startDate || undefined} onChange={event => setEndDate(event.target.value)}/></div>
            </div>
            <button type="submit" className="rh-primary" disabled={!user || creating}>{creating ? 'Creating your trip…' : 'Create trip'}<ArrowRight size={18}/></button>
          </form>
          {message && <p className="rh-notice" role="status">{message}</p>}
          <div className="rh-create-note"><Users size={17}/><span>Your trip is private to your invited crew.</span></div>
        </section>
      </div>
      <footer className="rh-footer"><span>✦ roam.</span><span>Made for the moments that matter.</span></footer>
    </div>
  </main>;
}
