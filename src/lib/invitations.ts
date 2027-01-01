import type { SupabaseClient } from '@supabase/supabase-js';

export interface TripInvitation {
  id: string;
  trip_id: string;
  email: string;
  expires_at: string;
  revoked_at: string | null;
}

/** Only the trip owner may invite an email address. Supabase RLS enforces this. */
export async function inviteTraveler(client: SupabaseClient, tripId: string, userId: string, email: string): Promise<TripInvitation> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail.includes('@')) throw new Error('Enter a valid email address.');
  const { data, error } = await client.from('trip_invitations')
    .insert({ trip_id: tripId, invited_by: userId, email: normalizedEmail })
    .select('id, trip_id, email, expires_at, revoked_at').single();
  if (error) throw error;
  return data;
}

export async function getTripInvitations(client: SupabaseClient, tripId: string): Promise<TripInvitation[]> {
  const { data, error } = await client.from('trip_invitations')
    .select('id, trip_id, email, expires_at, revoked_at').eq('trip_id', tripId);
  if (error) throw error;
  return data ?? [];
}

export async function acceptInvitation(client: SupabaseClient, invitationId: string, userId: string): Promise<string> {
  const { data: invitation, error: inviteError } = await client.from('trip_invitations')
    .select('trip_id').eq('id', invitationId).single();
  if (inviteError || !invitation) throw new Error('Invitation not found, expired, or intended for a different email.');
  const { error } = await client.from('trip_members')
    .upsert({ trip_id: invitation.trip_id, user_id: userId, role: 'member' }, { onConflict: 'trip_id,user_id', ignoreDuplicates: true });
  if (error) throw error;
  return invitation.trip_id;
}

export async function revokeInvitation(client: SupabaseClient, invitationId: string): Promise<void> {
  const { error } = await client.from('trip_invitations')
    .update({ revoked_at: new Date().toISOString() }).eq('id', invitationId).select('id').single();
  if (error) throw error;
}
