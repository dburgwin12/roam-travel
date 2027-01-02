'use client';
import { FormEvent, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

interface Booking {
  id: string;
  title: string;
  kind: 'flight' | 'ticket' | 'other';
  user_id: string;
  share_with_group: boolean;
}
interface Props { client: SupabaseClient; tripId: string; userId: string; }

export default function PersonalBookings({ client, tripId, userId }: Props) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<Booking['kind']>('ticket');
  const [share, setShare] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    client.from('personal_bookings').select('id,title,kind,user_id,share_with_group')
      .eq('trip_id', tripId).order('created_at').then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage(error.message);
        else setBookings(data ?? []);
      });
    return () => { active = false; };
  }, [client, tripId]);

  async function addBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    const { data, error } = await client.from('personal_bookings')
      .insert({ trip_id: tripId, user_id: userId, title: title.trim(), kind, share_with_group: share })
      .select('id,title,kind,user_id,share_with_group').single();
    if (error) { setMessage(error.message); return; }
    setBookings(current => [...current, data]);
    setTitle('');
    setShare(false);
  }

  return <section className="panel">
    <h2>Tickets & other bookings</h2>
    <p>Use the flight board above to coordinate flights. Other bookings are private by default. Shared descriptions are visible to your crew, so leave confirmation codes out of them.</p>
    <form onSubmit={addBooking}>
      <label htmlFor="bookingTitle">Booking description</label>
      <input id="bookingTitle" required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} placeholder="Flight to Cartagena" />
      <label htmlFor="bookingKind">Type</label>
      <select id="bookingKind" value={kind} onChange={event => setKind(event.target.value as Booking['kind'])}>
        <option value="ticket">Ticket</option><option value="other">Other</option>
      </select>
      <label><input type="checkbox" checked={share} onChange={event => setShare(event.target.checked)} /> Share with my trip group</label>
      <button className="primary">Save booking</button>
    </form>
    {bookings.map(booking => <div className="listentry" key={booking.id}>
      <strong>{booking.title}</strong>
      <span className="status">{booking.kind} · {booking.share_with_group ? 'Shared' : 'Private'}</span>
      {booking.user_id === userId && <button onClick={async () => {
        const { error } = await client.from('personal_bookings').delete().eq('id', booking.id);
        if (error) setMessage(error.message);
        else setBookings(current => current.filter(item => item.id !== booking.id));
      }}>Remove</button>}
    </div>)}
    {message && <p role="status">{message}</p>}
  </section>;
}
