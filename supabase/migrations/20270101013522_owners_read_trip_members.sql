create policy "Trip owners read all memberships" on public.trip_members for select to authenticated
using (exists(select 1 from public.trips t where t.id=trip_id and t.owner_id=(select auth.uid())));
-- Enforce that users cannot move a personal booking to another account or trip, including via upsert.
