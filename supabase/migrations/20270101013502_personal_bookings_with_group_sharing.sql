create table public.personal_bookings (
 id uuid primary key default gen_random_uuid(),
 trip_id uuid not null references public.trips(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 kind text not null check (kind in ('flight','ticket','other')),
 title text not null check (length(trim(title)) between 1 and 200),
 reference_url text,
 starts_at timestamptz,
 notes text not null default '',
 share_with_group boolean not null default false,
 created_at timestamptz not null default now(),
 constraint booking_url_https check (reference_url is null or reference_url ~* '^https://[^[:space:]]+$')
);
create index personal_bookings_trip_user_idx on public.personal_bookings(trip_id,user_id);
alter table public.personal_bookings enable row level security;
grant select,insert,update,delete on public.personal_bookings to authenticated;
create policy "Owners see own or shared bookings" on public.personal_bookings for select to authenticated
using (user_id=(select auth.uid()) or (
 share_with_group and exists(select 1 from public.trips t where t.id=trip_id and (
 t.owner_id=(select auth.uid()) or exists(
 select 1 from public.trip_members m where m.trip_id=t.id and m.user_id=(select auth.uid())
 )))));
create policy "Participants create own bookings" on public.personal_bookings for insert to authenticated
with check (user_id=(select auth.uid()) and exists(
 select 1 from public.trips t where t.id=trip_id and (
 t.owner_id=(select auth.uid()) or exists(
 select 1 from public.trip_members m where m.trip_id=t.id and m.user_id=(select auth.uid())
 ))));
create policy "Users update own bookings" on public.personal_bookings for update to authenticated
using (user_id=(select auth.uid())) with check (
 user_id=(select auth.uid()) and exists(
 select 1 from public.trips t where t.id=trip_id and (
 t.owner_id=(select auth.uid()) or exists(
 select 1 from public.trip_members m where m.trip_id=t.id and m.user_id=(select auth.uid())
 ))));
create policy "Users delete own bookings" on public.personal_bookings for delete to authenticated
using (user_id=(select auth.uid()));
create function public.prevent_booking_reassignment() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.user_id is distinct from old.user_id or new.trip_id is distinct from old.trip_id then
 raise exception 'Booking ownership and trip cannot change';
 end if;
 return new;
end $$;
revoke all on function public.prevent_booking_reassignment() from public,anon,authenticated;
create trigger booking_identity_guard before update on public.personal_bookings
for each row execute function public.prevent_booking_reassignment();
