'use client';

import { FormEvent, useEffect, useState } from 'react';
import InstallRoam from '@/components/InstallRoam';
import { useRoamProfileName } from '@/components/ProfileNameGate';
import { useRoamScrollReveal } from '@/lib/use-roam-scroll-reveal';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, CalendarDays, Compass, LogOut, MapPin, Plus, Users, Luggage, Sparkles, UserRound } from 'lucide-react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { clearDevicePushOnSignOut } from '@/lib/push-notifications';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import { getMyTrips } from '@/lib/trips';
import type { GroupTrip } from '@/types/trips';
import DestinationField from '@/components/DestinationField';
import CityStops from '@/components/CityStops';
import { cityRouteLabel,normalizeCityStops,type TripCityStop } from '@/lib/trip-city-stops';
import { TripCoverCredit,tripCoverBackground,useTripCover } from '@/components/TripCover';
import { findAndSaveTripCover } from '@/lib/destination-cover';
import { suggestTripName,type DestinationCity } from '@/lib/destination-cover-core';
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

function DashboardTripCard({trip,client,userId}:{trip:GroupTrip;client:SupabaseClient|null;userId?:string}){
  const cover=useTripCover(client,trip,userId);
  return <article className="rh-trip-card">
    <Link className="rh-trip-card-link" href={`/trips/${trip.id}`}>
      <div className={`rh-trip-art ${cover.fallback==='cartagena'?'rh-trip-coast':'rh-trip-world'}`} style={tripCoverBackground(cover.imageUrl,'card')}>
        <span className="rh-trip-badge">{trip.owner_id===userId?'Organizer':'Crew member'}</span>
        {!cover.imageUrl&&cover.fallback!=='cartagena'&&<Compass size={42} strokeWidth={1} className="rh-trip-compass"/>}
      </div>
      <div className="rh-trip-card-content">
        <h3>{trip.title}</h3>
        <div className="rh-card-detail"><MapPin size={15}/>{trip.destination||'Destination to decide'}</div>
        {!!trip.city_stops?.length&&<div className="rh-card-detail roam-route-label"><Compass size={15}/>{cityRouteLabel(trip.city_stops)}</div>}
        <div className="rh-card-detail"><CalendarDays size={15}/>{tripDates(trip)}</div>
        <div className="rh-trip-card-footer"><span>Explore your trip</span><ArrowRight size={18}/></div>
      </div>
    </Link>
    <TripCoverCredit cover={cover} className="rh-trip-card-credit"/>
  </article>;
}

export default function DashboardPage() {
  const router = useRouter();
  const profileName=useRoamProfileName();
  const [user, setUser] = useState<User | null>(null);
  const [trips, setTrips] = useState<GroupTrip[]>([]);
  const [title, setTitle] = useState('');
  const [titleEdited,setTitleEdited]=useState(false);
  const [destination, setDestination] = useState('');
  const [selectedCity,setSelectedCity]=useState<DestinationCity|null>(null);
  const [cityStops,setCityStops]=useState<TripCityStop[]>([]);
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
        .insert({ city_stops: normalizeCityStops(cityStops), owner_id: user.id, title: title.trim(), destination: destination.trim(), start_date: startDate || null, end_date: endDate || null })
        .select('*').single();
      if (error) throw error;
      const created=data as GroupTrip;
      let finished=created;
      let coverSaved=false;
      setMessage('Trip created. Looking for a licensed destination photo…');
      try {
        const covered=await findAndSaveTripCover(client,created,user.id,selectedCity,setMessage);
        if(covered){finished=covered;coverSaved=true;}
      } catch {
        // A failure in optional photography must never report the already
        // created private trip as failed or invite a duplicate creation.
      }
      setTrips(current=>[finished,...current]);
      setTitle('');setTitleEdited(false);
      setDestination('');setSelectedCity(null);setCityStops([]);
      setStartDate('');setEndDate('');
      setMessage(coverSaved?'Your trip is ready with a licensed destination photo!':'Your trip is ready! If no verified photo was available, use trip settings to change or retry the cover.');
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

  const featuredTrip = trips.find(trip => trip.start_date && (!trip.end_date || trip.end_date >= new Date().toISOString().slice(0,10))) ?? trips[0];
  const featuredCover=useTripCover(client,featuredTrip,user?.id);
  useRoamScrollReveal('.roam-home',String(loading)+':'+trips.length);

  if (loading) {
    return <main className="roam-home"><div className="rh-loading" role="status"><Compass size={28} /><strong>Getting your travel space ready…</strong></div></main>;
  }

  const hostedTrips = trips.filter(trip => trip.owner_id === user?.id).length;
  const name=profileName.split(/\s+/)[0];

  return <main className="roam-home">
    <header className="rh-topbar">
      <div className="rh-shell rh-nav">
        <Link className="rh-brand" href="/dashboard" aria-label="Roam home">
          <span className="rh-mark"><Compass size={22} strokeWidth={2.1}/></span>
          <span>roam<span>.</span><small>YOUR GROUP TRAVEL SPACE</small></span>
        </Link>
        <div className="rh-nav-actions">
          {user&&<Link href="/profile" className="roam-profile-link" aria-label="Edit your profile"><UserRound size={17}/><span>Profile</span></Link>}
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
      {user&&<InstallRoam/>}

      <section className={`rh-hero ${featuredCover.fallback==='cartagena'?'rh-hero-coast':'rh-hero-world'}`} style={tripCoverBackground(featuredCover.imageUrl,'hero')} aria-labelledby="rh-hero-heading">
        <div className="rh-hero-top">
          <span className="rh-hero-badge"><Users size={15}/>{featuredTrip ? 'YOUR GROUP GETAWAY' : 'A NEW ADVENTURE'}</span>
          <TripCoverCredit cover={featuredCover} className="rh-hero-credit"/>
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
            {trips.map(trip=><DashboardTripCard key={trip.id} trip={trip} client={client} userId={user?.id}/>)}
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
          <p>Choose a country, region, or initial city. Add your city stops now or later.</p>
          <form onSubmit={createTrip}>
            <label htmlFor="triptitle">Trip name</label>
            <input id="triptitle" value={title} required maxLength={200} disabled={creating} onChange={event=>{setTitleEdited(true);setTitle(event.target.value);}} placeholder="Your trip name"/>
            {titleEdited&&destination.trim()&&<button type="button" className="rh-use-title" disabled={creating} onClick={()=>{setTitleEdited(false);setTitle(suggestTripName(destination,startDate,selectedCity));}}>Use suggested trip name</button>}
            <DestinationField id="destination" label="Main destination" allowAreas placeholder="City, country or region" value={destination} disabled={creating} onChange={(value,city)=>{setDestination(value);setSelectedCity(city);if(!titleEdited)setTitle(suggestTripName(value,startDate,city));}}/>
            <div className="rh-date-row">
              <div><label htmlFor="tripstart">Start date <span>(optional)</span></label><input type="date" id="tripstart" value={startDate} disabled={creating} onChange={event=>{const value=event.target.value;setStartDate(value);if(!titleEdited)setTitle(suggestTripName(destination,value,selectedCity));}}/></div>
              <div><label htmlFor="tripend">End date <span>(optional)</span></label><input type="date" id="tripend" value={endDate} disabled={creating} min={startDate || undefined} onChange={event=>setEndDate(event.target.value)}/></div>
            </div>
            <CityStops id="create-stops" stops={cityStops} onChange={setCityStops} disabled={creating}/>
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
