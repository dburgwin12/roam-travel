-- Break the trips -> trip_members -> trips SELECT policy cycle.
-- Only the current authenticated user's ownership can be checked.
create or replace function roam_private.is_trip_owner(target_trip_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.trips t
    where t.id = target_trip_id and t.owner_id = auth.uid()
  );
$$;
revoke all on function roam_private.is_trip_owner(uuid) from public, anon, authenticated;
grant execute on function roam_private.is_trip_owner(uuid) to authenticated;
alter policy "Trip owners read all memberships" on public.trip_members
  using (roam_private.is_trip_owner(trip_id));

-- Only an organizer can control an approved itinerary item. Creators
-- may withdraw their own unapproved suggestion, but not a confirmed plan.
alter policy "Owners and creators delete itinerary" on public.itinerary_items
  using (
    roam_private.is_trip_owner(trip_id) or (
      status = 'suggested'
      and created_by = (select auth.uid())
      and exists (select 1 from public.trip_members m
        where m.trip_id = itinerary_items.trip_id and m.user_id = (select auth.uid()))
    )
  );
