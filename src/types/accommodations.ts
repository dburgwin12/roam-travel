export type AccommodationStatus = 'suggested' | 'confirmed' | 'rejected';

export interface TripAccommodation {
  id: string;
  trip_id: string;
  added_by: string;
  name: string;
  listing_url: string | null;
  address: string | null;
  check_in: string | null;
  check_out: string | null;
  guest_capacity: number | null;
  notes: string;
  status: AccommodationStatus;
}

export interface NewAccommodation {
  name: string;
  listingUrl?: string;
  address?: string;
  checkIn?: string;
  checkOut?: string;
  guestCapacity?: number;
  notes?: string;
}
