export type AccommodationType = 'airbnb' | 'hotel' | 'other';

export type AccommodationStatus = 'suggested' | 'confirmed' | 'rejected';

export interface TripAccommodation {
  id: string;
  trip_id: string;
  added_by: string;
  name: string;
  accommodation_type: AccommodationType;
  room_count: number | null;
  city?: string | null;
  listing_url: string | null;
  address: string | null;
  check_in: string | null;
  check_out: string | null;
  check_in_time: string | null;
  check_out_time: string | null;
  booked_guests: number | null;
  beds: number | null;
  guest_capacity: number | null;
  guest_capacity_at_least: boolean;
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
  accommodationType?: AccommodationType;
  roomCount?: number;
  city?: string;
  listingUrl?: string;
  address?: string;
  checkIn?: string;
  checkOut?: string;
  checkInTime?: string;
  checkOutTime?: string;
  bookedGuests?: number;
  beds?: number;
  guestCapacity?: number;
  guestCapacityAtLeast?: boolean;
  bedrooms?: number;
  bathrooms?: number;
  totalPrice?: number;
  currency?: string;
  imagePath?: string | null;
  notes?: string;
}
