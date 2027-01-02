'use client';
import { FormEvent, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GroupTrip } from '@/types/trips';
import DestinationField from '@/components/DestinationField';
import CityStops from '@/components/CityStops';
import { normalizeCityStops,type TripCityStop } from '@/lib/trip-city-stops';
import TripCoverSettings from '@/components/TripCoverSettings';
import type { DestinationCity } from '@/lib/destination-cover-core';

interface Props {
  client: SupabaseClient;
  trip: GroupTrip;
  onSaved: (trip: GroupTrip) => void;
}

export default function TripSettings({ client, trip, onSaved }: Props) {
  const [title, setTitle] = useState(trip.title);
  const [destination, setDestination] = useState(trip.destination);
  const [selectedCity,setSelectedCity]=useState<DestinationCity|null>(null);
  const [startDate, setStartDate] = useState(trip.start_date ?? '');
  const [endDate, setEndDate] = useState(trip.end_date ?? '');
  const [cityStops,setCityStops]=useState<TripCityStop[]>(trip.city_stops??[]);
  const [message, setMessage] = useState('');

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || !destination.trim()) return;
    if (startDate && endDate && endDate < startDate) {
      setMessage('Checkout date must not precede the start date.');
      return;
    }
    let normalized:TripCityStop[];
    try{normalized=normalizeCityStops(cityStops);}catch(error){setMessage(error instanceof Error?error.message:'Check the city stops.');return;}
    const { data, error } = await client.from('trips')
      .update({
        city_stops:normalized,
        title: title.trim(),
        destination: destination.trim(),
        start_date: startDate || null,
        end_date: endDate || null
      })
      .eq('id', trip.id).select('*').single();
    if (error) { setMessage(error.message); return; }
    onSaved(data);
    setMessage('Trip settings saved.');
  }

  return <><section className="panel">
    <h2>Official trip settings</h2>
    <p>Only the trip owner can change the main destination, route and dates.</p>
    <form onSubmit={saveSettings}>
      <label htmlFor="tripName">Trip name</label>
      <input id="tripName" required value={title} onChange={event => setTitle(event.target.value)} />
      <DestinationField id="tripDestination" label="Main destination" allowAreas placeholder="City, country or region" value={destination} onChange={(value,city)=>{setDestination(value);setSelectedCity(city);}}/>
      <label htmlFor="tripStart">Start date</label>
      <input id="tripStart" type="date" value={startDate} onChange={event => setStartDate(event.target.value)} />
      <label htmlFor="tripEnd">End date</label>
      <input id="tripEnd" type="date" value={endDate} onChange={event => setEndDate(event.target.value)} />
      <div id="trip-city-stops"><CityStops id="edit-stops" stops={cityStops} onChange={setCityStops}/></div>
      <button className="primary">Save trip</button>
    </form>
    {message && <p role="status">{message}</p>}
  </section><TripCoverSettings client={client} trip={trip} selectedCity={selectedCity} onSaved={onSaved}/></>;
}
