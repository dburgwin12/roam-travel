-- Membership writes must also avoid re-entering trips' RLS.
alter policy "Owners add trip members" on public.trip_members
  with check (role = 'member' and roam_private.is_trip_owner(trip_id));
alter policy "Owners update member roles" on public.trip_members
  using (role <> 'owner' and roam_private.is_trip_owner(trip_id))
  with check (role in ('member','co_organizer') and roam_private.is_trip_owner(trip_id));
alter policy "Owners remove members" on public.trip_members
  using (role = 'member' and roam_private.is_trip_owner(trip_id));

-- An invitee's membership insert reads invitations. Its SELECT policy
-- must not consult trips and recurse into the same membership relation.
alter policy "Owners view invitations" on public.trip_invitations
  using (roam_private.is_trip_owner(trip_id));
alter policy "Owners create invitations" on public.trip_invitations
  with check (invited_by = (select auth.uid()) and revoked_at is null
    and expires_at > now() and roam_private.is_trip_owner(trip_id));
alter policy "Owners revoke invitations" on public.trip_invitations
  using (roam_private.is_trip_owner(trip_id))
  with check (roam_private.is_trip_owner(trip_id));
