drop policy "Owners and creators delete itinerary" on public.itinerary_items;
create policy "Owners and creators delete itinerary" on public.itinerary_items for delete to authenticated
using (
 exists (
 select 1 from public.trips t where t.id = trip_id and (
 t.owner_id = (select auth.uid()) or
 (created_by = (select auth.uid()) and exists (
 select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid())
 ))
 ))
);
drop policy "Members delete own votes" on public.experience_votes;
create policy "Members delete own votes" on public.experience_votes for delete to authenticated
using (
 user_id = (select auth.uid()) and exists (
 select 1 from public.itinerary_items i join public.trips t on t.id = i.trip_id
 where i.id = itinerary_item_id and (
 t.owner_id = (select auth.uid()) or exists (
 select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid())
 ))
 )
);
