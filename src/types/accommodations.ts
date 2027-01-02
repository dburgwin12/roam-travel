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
  bedrooms: number | null;
  bathrooms: number | null;
  total_price: number | null;
  price_currency: string;
  image_path: string | null;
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
  bedrooms?: number;
  bathrooms?: number;
  totalPrice?: number;
  currency?: string;
  imagePath?: string | null;
  notes?: string;
}
