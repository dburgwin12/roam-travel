alter table public.trip_members drop constraint if exists trip_members_role_check;
alter table public.trip_members add constraint trip_members_role_check check (role in ('owner','co_organizer','member'));
alter table public.itinerary_items add column if not exists status text not null default 'suggested';
alter table public.itinerary_items add constraint itinerary_status_check check (status in ('suggested','approved','rejected'));
alter table public.itinerary_items add column if not exists reviewed_by uuid references public.profiles(id);
alter table public.itinerary_items add column if not exists reviewed_at timestamptz;
alter table public.experience_votes drop column vote;
alter table public.experience_votes add column choice text not null default 'maybe' check (choice in ('yes','maybe','no'));

-- Owner can promote or demote members but cannot transfer ownership by changing a membership row.
drop policy "Owners add trip members" on public.trip_members;
create policy "Owners add trip members" on public.trip_members for insert to authenticated
with check (role = 'member' and exists (
 select 1 from public.trips t where t.id = trip_id and t.owner_id = (select auth.uid())
));
create policy "Owners update member roles" on public.trip_members for update to authenticated
using (role <> 'owner' and exists (
 select 1 from public.trips t where t.id = trip_id and t.owner_id = (select auth.uid())
))
with check (role in ('member','co_organizer') and exists (
 select 1 from public.trips t where t.id = trip_id and t.owner_id = (select auth.uid())
));

-- All members can propose. Only owner and co-organizers can approve or reject.
drop policy "Trip members add itinerary items" on public.itinerary_items;
create policy "Members suggest itinerary items" on public.itinerary_items for insert to authenticated
with check (
 created_by = (select auth.uid()) and status = 'suggested'
 and reviewed_by is null and reviewed_at is null
 and exists (select 1 from public.trips t where t.id = trip_id and (
 t.owner_id = (select auth.uid()) or exists (
 select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid())
 )))
);
drop policy "Owners and creators update itinerary" on public.itinerary_items;
create policy "Organizers review itinerary" on public.itinerary_items for update to authenticated
using (exists (
 select 1 from public.trips t where t.id = trip_id and (
 t.owner_id = (select auth.uid()) or exists (
 select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid()) and m.role = 'co_organizer'
 ))))
with check (exists (
 select 1 from public.trips t where t.id = trip_id and (
 t.owner_id = (select auth.uid()) or exists (
 select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid()) and m.role = 'co_organizer'
 ))));
-- Reviewers are set by the application; RLS controls who can review, and a trigger enforces audit identity.
create or replace function public.enforce_itinerary_review() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
 if new.trip_id is distinct from old.trip_id or new.created_by is distinct from old.created_by then
   raise exception 'Trip and creator cannot be changed';
 end if;
 if new.status is distinct from old.status then
   new.reviewed_by := auth.uid();
   new.reviewed_at := now();
 elsif new.reviewed_by is distinct from old.reviewed_by or new.reviewed_at is distinct from old.reviewed_at then
   raise exception 'Review audit fields cannot be edited directly';
 end if;
 return new;
end $$;
revoke all on function public.enforce_itinerary_review() from public, anon, authenticated;
create trigger itinerary_review_audit before update on public.itinerary_items
for each row execute function public.enforce_itinerary_review();

-- Votes can be cast only by actual trip members, never by outsiders.
drop policy "Members read votes" on public.experience_votes;
drop policy "Members vote for themselves" on public.experience_votes;
drop policy "Members change their votes" on public.experience_votes;
drop policy "Members remove their votes" on public.experience_votes;
create policy "Trip members read votes" on public.experience_votes for select to authenticated
using (exists (select 1 from public.itinerary_items i join public.trips t on t.id = i.trip_id
 where i.id = itinerary_item_id and (t.owner_id = (select auth.uid()) or exists (
 select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid())
 ))));
create policy "Trip members cast own votes" on public.experience_votes for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
 select 1 from public.itinerary_items i join public.trips t on t.id = i.trip_id
 where i.id = itinerary_item_id and i.status = 'suggested' and
 (t.owner_id = (select auth.uid()) or exists (
 select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid())
 ))));
create policy "Trip members update own votes" on public.experience_votes for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()) and exists (
 select 1 from public.itinerary_items i join public.trips t on t.id = i.trip_id
 where i.id = itinerary_item_id and i.status = 'suggested' and
 (t.owner_id = (select auth.uid()) or exists (
 select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid())
 ))));
create policy "Members delete own votes" on public.experience_votes for delete to authenticated
using (user_id = (select auth.uid()));
