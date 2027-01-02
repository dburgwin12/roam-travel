import {normalizeActivitySchedule,type ActivityAttendee} from '@/lib/activity-schedule';
import { safeRestaurantMenuUrl } from '@/lib/travel-import';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ActivitySuggestion, ActivityVote, GroupTrip, NewActivity, TripMember, VoteChoice } from '@/types/trips';

/**
 * All writes use the signed-in user's Supabase client.
 * Row Level Security validates permissions on the server.
 */
export async function getMyTrips(client: SupabaseClient, userId: string): Promise<GroupTrip[]> {
  const { data: ownedTrips, error: ownerError } = await client
    .from('trips').select('*').eq('owner_id', userId);
  if (ownerError) throw ownerError;

  const { data: memberships, error: membershipError } = await client
    .from('trip_members').select('trip_id').eq('user_id', userId);
  if (membershipError) throw membershipError;

  const memberTripIds = (memberships ?? []).map(member => member.trip_id);
  if (memberTripIds.length === 0) return ownedTrips ?? [];

  const { data: sharedTrips, error: sharedError } = await client
    .from('trips').select('*').in('id', memberTripIds);
  if (sharedError) throw sharedError;

  return Array.from(new Map(
    [...(ownedTrips ?? []), ...(sharedTrips ?? [])].map(trip => [trip.id, trip as GroupTrip])
  ).values());
}

export async function getTripSuggestions(client: SupabaseClient, tripId: string): Promise<ActivitySuggestion[]> {
  const { data, error } = await client
    .from('itinerary_items').select('*, experience_votes(itinerary_item_id,user_id,choice)').eq('trip_id', tripId).order('created_at');
  if (error) throw error;
  return (data ?? []).map(item => ({ ...item, experience_votes: (item.experience_votes ?? []) as ActivityVote[] }));
}

function activityFields(activity: NewActivity) {
  const menuUrl=safeRestaurantMenuUrl(activity.menuUrl);
  if(activity.menuUrl?.trim()&&!menuUrl)throw new Error('Enter a public HTTPS restaurant menu URL or leave it blank.');
  return {
    ...normalizeActivitySchedule(activity.city,activity.scheduledDate,activity.scheduledStartTime,activity.scheduledEndTime),
    title: activity.title.trim(), notes: activity.notes ?? '',
    source_url: activity.sourceUrl || null, menu_url: menuUrl, location: activity.location || null,
    price_amount: activity.price ?? null, price_currency: activity.currency || 'USD', price_basis: activity.priceBasis || 'unspecified', price_qualifier: activity.priceQualifier || 'estimate',
    duration: activity.duration || null, scheduled_date: activity.scheduledDate || null,
    image_path: activity.imagePath || null, photo_attribution: activity.photoAttribution || null,
  };
}

export async function suggestActivity(
  client: SupabaseClient, tripId: string, userId: string,
  input: NewActivity | string, notes = ''
): Promise<ActivitySuggestion> {
  const activity = typeof input === 'string' ? { title: input, notes } : input;
  const { data, error } = await client.from('itinerary_items')
    .insert({ ...activityFields(activity), trip_id: tripId, created_by: userId, status: 'suggested' })
    .select('*').single();
  if (error) throw error;
  return data;
}

export async function updateActivity(client: SupabaseClient, id: string, activity: NewActivity): Promise<void> {
  const { error } = await client.from('itinerary_items').update(activityFields(activity)).eq('id', id).select('id').single();
  if (error) throw error;
}

export async function reviewActivity(
  client: SupabaseClient,
  suggestionId: string,
  decision: 'approved' | 'rejected'
): Promise<void> {
  const { error } = await client.from('itinerary_items')
    .update({ status: decision }).eq('id', suggestionId).select('id').single();
  if (error) throw error;
}

export async function voteOnActivity(
  client: SupabaseClient,
  suggestionId: string,
  userId: string,
  choice: VoteChoice
): Promise<void> {
  const { error } = await client.from('experience_votes')
    .upsert({ itinerary_item_id: suggestionId, user_id: userId, choice });
  if (error) throw error;
}

export async function changeMemberRole(
  client: SupabaseClient,
  tripId: string,
  userId: string,
  role: 'co_organizer' | 'member'
): Promise<void> {
  const { error } = await client.from('trip_members')
    .update({ role }).eq('trip_id', tripId).eq('user_id', userId).select('user_id').single();
  if (error) throw error;
}

export async function getTripMembers(client: SupabaseClient, tripId: string): Promise<TripMember[]> {
  const { data, error } = await client.from('trip_members')
    .select('*').eq('trip_id', tripId);
  if (error) throw error;
  return data ?? [];
}

/** The database permits owner removal and revokes the removed member's invitation. */
export async function removeTripMember(client: SupabaseClient, tripId: string, userId: string): Promise<void> {
  const { error } = await client.from('trip_members')
    .delete().eq('trip_id', tripId).eq('user_id', userId).select('user_id').single();
  if (error) throw error;
}

/** Only current trip members may request display names; no email addresses. */
export async function getActivityRoster(client:SupabaseClient,tripId:string):Promise<ActivityAttendee[]> {
 const {data,error}=await client.rpc('roam_money_roster',{p_trip_id:tripId});
 if(error)throw error;return data??[];
}
