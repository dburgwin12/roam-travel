import type { SupabaseClient } from '@supabase/supabase-js';
import type { NewAccommodation, TripAccommodation } from '@/types/accommodations';
import { classifyTravelUrl } from '@/lib/travel-import';

export function isAirbnbListingUrl(value: string): boolean {
  return classifyTravelUrl(value).kind === 'airbnb-listing';
}

export async function getTripAccommodations(client: SupabaseClient, tripId: string): Promise<TripAccommodation[]> {
  const { data, error } = await client.from('trip_accommodations').select('*').eq('trip_id', tripId).order('created_at');
  if (error) throw error;
  return data ?? [];
}

function accommodationFields(accommodation: NewAccommodation) {
  if (!accommodation.name.trim()) throw new Error('Enter a property name.');
  const link = accommodation.listingUrl ? classifyTravelUrl(accommodation.listingUrl) : null;
  if (link && link.kind !== 'airbnb-listing') throw new Error('Only a public Airbnb listing can be shared here.');
  return {
    name: accommodation.name.trim(), listing_url: link?.url ?? null,
    address: accommodation.address || null, check_in: accommodation.checkIn || null,
    check_out: accommodation.checkOut || null, check_in_time: accommodation.checkInTime || null, check_out_time: accommodation.checkOutTime || null, guest_capacity: accommodation.guestCapacity ?? null, guest_capacity_at_least: accommodation.guestCapacity != null && accommodation.guestCapacityAtLeast === true, booked_guests: accommodation.bookedGuests ?? null, beds: accommodation.beds ?? null,
    bedrooms: accommodation.bedrooms ?? null, bathrooms: accommodation.bathrooms ?? null,
    total_price: accommodation.totalPrice ?? null, price_currency: accommodation.currency || 'USD',
    image_path: accommodation.imagePath || null, notes: accommodation.notes || '',
  };
}

export async function suggestAccommodation(
  client: SupabaseClient, tripId: string, userId: string, accommodation: NewAccommodation
): Promise<TripAccommodation> {
  const { data, error } = await client.from('trip_accommodations').insert({
    ...accommodationFields(accommodation), trip_id: tripId, added_by: userId, status: 'suggested'
  }).select('*').single();
  if (error) throw error;
  return data;
}

export async function updateAccommodation(client: SupabaseClient, id: string, accommodation: NewAccommodation): Promise<void> {
  const { error } = await client.from('trip_accommodations').update(accommodationFields(accommodation)).eq('id', id).select('id').single();
  if (error) throw error;
}

export async function reviewAccommodation(client: SupabaseClient, accommodationId: string, status: 'confirmed' | 'rejected'): Promise<void> {
  const { error } = await client.from('trip_accommodations').update({ status }).eq('id', accommodationId).select('id').single();
  if (error) throw error;
}
