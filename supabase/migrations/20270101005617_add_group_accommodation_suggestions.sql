create table public.trip_accommodations (
 id uuid primary key default gen_random_uuid(),
 trip_id uuid not null references public.trips(id) on delete cascade,
 added_by uuid not null references public.profiles(id),
 name text not null,
 listing_url text,
 address text,
 check_in date,
 check_out date,
 guest_capacity integer check (guest_capacity is null or guest_capacity > 0),
 notes text not null default '',
 status text not null default 'suggested' check (status in ('suggested','confirmed','rejected')),
 created_at timestamptz not null default now(),
 constraint valid_stay_dates check (check_out is null or check_in is null or check_out >= check_in),
 constraint valid_listing_url check (listing_url is null or listing_url ~* '^https://(www\.)?airbnb\.[a-z.]+/rooms/[0-9]+([/?#].*)?$')
);
create unique index one_confirmed_accommodation_per_trip on public.trip_accommodations(trip_id) where status = 'confirmed';
create index accommodation_trip_idx on public.trip_accommodations(trip_id);
alter table public.trip_accommodations enable row level security;
grant select, insert, update, delete on public.trip_accommodations to authenticated;
create policy "Trip participants read accommodations" on public.trip_accommodations
for select to authenticated using (
 exists (select 1 from public.trips t where t.id = trip_id and
 (t.owner_id = (select auth.uid()) or exists
 (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid()))))
);
create policy "Trip participants suggest accommodations" on public.trip_accommodations
for insert to authenticated with check (
 added_by = (select auth.uid()) and status = 'suggested'
 and exists (select 1 from public.trips t where t.id = trip_id and
 (t.owner_id = (select auth.uid()) or exists
 (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid()))))
);
create policy "Organizers update accommodations" on public.trip_accommodations
for update to authenticated using (
 exists (select 1 from public.trips t where t.id = trip_id and
 (t.owner_id = (select auth.uid()) or exists
 (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid()) and m.role = 'co_organizer')))
) with check (
 exists (select 1 from public.trips t where t.id = trip_id and
 (t.owner_id = (select auth.uid()) or exists
 (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid()) and m.role = 'co_organizer')))
);
create policy "Organizers delete accommodations" on public.trip_accommodations
for delete to authenticated using (
 exists (select 1 from public.trips t where t.id = trip_id and
 (t.owner_id = (select auth.uid()) or exists
 (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid()) and m.role = 'co_organizer')))
);
create function public.prevent_accommodation_reassignment() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
 if new.trip_id is distinct from old.trip_id or new.added_by is distinct from old.added_by then
 raise exception 'Accommodation trip and creator cannot be changed';
 end if;
 return new;
end $$;
revoke all on function public.prevent_accommodation_reassignment() from public, anon, authenticated;
create trigger accommodation_reassignment_guard before update on public.trip_accommodations
for each row execute function public.prevent_accommodation_reassignment();
