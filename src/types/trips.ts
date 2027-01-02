import type { TripCityStop } from '@/lib/trip-city-stops';
export type { TripCityStop } from '@/lib/trip-city-stops';
import type { PhotoAttribution } from '@/lib/wikimedia-photo';
import type { CoverAttribution, CoverMode } from '@/lib/destination-cover-core';
/** Roles are assigned by the trip owner, never by the traveler. */
export type TripRole = 'owner' | 'co_organizer' | 'member';

export type SuggestionStatus = 'suggested' | 'approved' | 'rejected';

export type PriceQualifier = 'estimate' | 'from' | 'exact';

export type PriceBasis = 'unspecified' | 'per_person' | 'total';

export type VoteChoice = 'yes' | 'maybe' | 'no';

export interface GroupTrip {
  id: string;
  owner_id: string;
  title: string;
  destination: string;
  start_date: string | null;
  end_date: string | null;
  city_stops?: TripCityStop[];
  cover_image_path?: string | null;
  cover_photo_attribution?: CoverAttribution | null;
  cover_mode?: CoverMode | null;
  cover_destination?: string | null;
}

export interface TripMember {
  trip_id: string;
  user_id: string;
  role: TripRole;
}

export interface ActivitySuggestion {
  id: string;
  trip_id: string;
  title: string;
  notes: string;
  scheduled_date: string | null;
  city?: string | null;
  scheduled_start_time?: string | null;
  scheduled_end_time?: string | null;
  source_url: string | null;
  menu_url?: string | null;
  location: string | null;
  price_amount: number | null;
  price_currency: string;
  price_basis: PriceBasis;
  price_qualifier: PriceQualifier;
  duration: string | null;
  image_path: string | null;
  photo_attribution?: PhotoAttribution | null;
  created_by: string;
  status: SuggestionStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  experience_votes?: ActivityVote[];
}

export interface ActivityVote {
  itinerary_item_id: string;
  user_id: string;
  choice: VoteChoice;
}

export interface NewActivity {
  title: string;
  sourceUrl?: string;
  menuUrl?: string | null;
  location?: string;
  price?: number;
  currency?: string;
  priceBasis?: PriceBasis;
  priceQualifier?: PriceQualifier;
  duration?: string;
  scheduledDate?: string;
  city?: string;
  scheduledStartTime?: string;
  scheduledEndTime?: string;
  imagePath?: string | null;
  photoAttribution?: PhotoAttribution | null;
  notes?: string;
}
