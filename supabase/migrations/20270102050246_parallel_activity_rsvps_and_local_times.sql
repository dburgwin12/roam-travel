-- Timed independent plans; no uniqueness constraint on date/time or people.
alter table public.itinerary_items
 add column city text constraint valid_itinerary_city check (city is null or (char_length(city)<=200 and char_length(btrim(city))>0)),
 add column scheduled_start_time time without time zone,
 add column scheduled_end_time time without time zone,
 add constraint valid_itinerary_local_times check (
   (scheduled_start_time is null or scheduled_date is not null)
   and (scheduled_end_time is null or (scheduled_date is not null and scheduled_start_time is not null and scheduled_end_time>=scheduled_start_time))
 );
-- Members can maintain their own RSVP after an organizer approves an activity.
-- No changes to organizer-only status review or the read policy.
alter policy "Trip members cast own votes" on public.experience_votes
with check (user_id = (select auth.uid()) and exists (
 select 1 from public.itinerary_items i join public.trips t on t.id=i.trip_id
 where i.id=itinerary_item_id and i.status in ('suggested','approved') and
 (t.owner_id=(select auth.uid()) or exists (
 select 1 from public.trip_members m where m.trip_id=t.id and m.user_id=(select auth.uid())))));
alter policy "Trip members update own votes" on public.experience_votes
using (user_id = (select auth.uid()) and exists (
 select 1 from public.itinerary_items i join public.trips t on t.id=i.trip_id
 where i.id=itinerary_item_id and i.status in ('suggested','approved') and
 (t.owner_id=(select auth.uid()) or exists (
 select 1 from public.trip_members m where m.trip_id=t.id and m.user_id=(select auth.uid())))))
with check (user_id = (select auth.uid()) and exists (
 select 1 from public.itinerary_items i join public.trips t on t.id=i.trip_id
 where i.id=itinerary_item_id and i.status in ('suggested','approved') and
 (t.owner_id=(select auth.uid()) or exists (
 select 1 from public.trip_members m where m.trip_id=t.id and m.user_id=(select auth.uid())))));
