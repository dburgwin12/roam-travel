import type { SupabaseClient } from '@supabase/supabase-js';
import type { NewAccommodation, TripAccommodation } from '@/types/accommodations';

export function isAirbnbListingUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      /^([a-z0-9-]+\.)?airbnb\.[a-z.]+$/i.test(url.hostname) &&
      /^\/rooms\/\d+\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

/** Only authorized trip members can read accommodation records. */
export async function getTripAccommodations(
  client: SupabaseClient,
  tripId: string
): Promise<TripAccommodation[]> {
  const { data, error } = await client.from('trip_accommodations')
    .select('*').eq('trip_id', tripId).order('created_at');
  if (error) throw error;
  return data ?? [];
}

/** All suggestions start unconfirmed; RLS prevents members from bypassing approval. */
export async function suggestAccommodation(
  client: SupabaseClient,
  tripId: string,
  userId: string,
  accommodation: NewAccommodation
): Promise<TripAccommodation> {
  if (!accommodation.name.trim()) throw new Error('Enter a property name.');
  if (accommodation.listingUrl && !isAirbnbListingUrl(accommodation.listingUrl)) {
    throw new Error('Enter a valid Airbnb listing URL.');
  }

  const { data, error } = await client.from('trip_accommodations').insert({
    trip_id: tripId,
    added_by: userId,
    name: accommodation.name.trim(),
    listing_url: accommodation.listingUrl || null,
    address: accommodation.address || null,
    check_in: accommodation.checkIn || null,
    check_out: accommodation.checkOut || null,
    guest_capacity: accommodation.guestCapacity || null,
    notes: accommodation.notes || '',
    status: 'suggested'
  }).select('*').single();

  if (error) throw error;
  return data;
}

/** RLS allows only the owner or a co-organizer to confirm a property. */
export async function reviewAccommodation(
  client: SupabaseClient,
  accommodationId: string,
  status: 'confirmed' | 'rejected'
): Promise<void> {
  const { error } = await client.from('trip_accommodations')
    .update({ status }).eq('id', accommodationId).select('id').single();
  if (error) throw error;
}
