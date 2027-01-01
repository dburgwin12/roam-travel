-- Roam initial schema: private group trips and public experiences.
create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  avatar_url text,
  created_at timestamptz not null default now()
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  destination text not null default 'Cartagena, Colombia',
  start_date date,
  end_date date,
  created_at timestamptz not null default now(),
  constraint valid_trip_dates check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.trip_members (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  joined_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);

create table public.experiences (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null,
  location text not null,
  description text not null default '',
  image_url text,
  estimated_price_usd numeric(10,2) check (estimated_price_usd >= 0),
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.itinerary_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  experience_id uuid references public.experiences(id) on delete set null,
  title text not null,
  scheduled_date date,
  notes text not null default '',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.experience_votes (
  itinerary_item_id uuid not null references public.itinerary_items(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  vote boolean not null,
  created_at timestamptz not null default now(),
  primary key (itinerary_item_id, user_id)
);

create index trips_owner_idx on public.trips(owner_id);
create index trip_members_user_idx on public.trip_members(user_id);
create index itinerary_trip_idx on public.itinerary_items(trip_id);
create index experiences_published_idx on public.experiences(is_published);
create index votes_user_idx on public.experience_votes(user_id);

alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.experiences enable row level security;
alter table public.itinerary_items enable row level security;
alter table public.experience_votes enable row level security;

create policy "Users read their own profile" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "Users create their own profile" on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy "Users update their own profile" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Owners and members read trips" on public.trips for select to authenticated
using (owner_id = (select auth.uid()) or exists (select 1 from public.trip_members m where m.trip_id = id and m.user_id = (select auth.uid())));
create policy "Users create their own trips" on public.trips for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Owners update trips" on public.trips for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owners delete trips" on public.trips for delete to authenticated using (owner_id = (select auth.uid()));

-- Members can read their own membership, avoiding recursive membership policies.
create policy "Members read their membership" on public.trip_members for select to authenticated using (user_id = (select auth.uid()));
create policy "Owners add trip members" on public.trip_members for insert to authenticated
with check (exists (select 1 from public.trips t where t.id = trip_id and t.owner_id = (select auth.uid()))
and (role = 'member' or (role = 'owner' and user_id = (select auth.uid()))));
create policy "Owners remove members" on public.trip_members for delete to authenticated
using (role = 'member' and exists (select 1 from public.trips t where t.id = trip_id and t.owner_id = (select auth.uid())));

create policy "Anyone reads published experiences" on public.experiences for select to anon, authenticated using (is_published = true);

create policy "Trip members read itinerary" on public.itinerary_items for select to authenticated
using (exists (select 1 from public.trips t where t.id = trip_id and (t.owner_id = (select auth.uid()) or exists (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid())))));
create policy "Trip members add itinerary items" on public.itinerary_items for insert to authenticated
with check (created_by = (select auth.uid()) and exists (select 1 from public.trips t where t.id = trip_id and (t.owner_id = (select auth.uid()) or exists (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid())))));
create policy "Owners and creators update itinerary" on public.itinerary_items for update to authenticated
using (created_by = (select auth.uid()) or exists (select 1 from public.trips t where t.id = trip_id and t.owner_id = (select auth.uid())))
with check (created_by = (select auth.uid()) or exists (select 1 from public.trips t where t.id = trip_id and t.owner_id = (select auth.uid())));
create policy "Owners and creators delete itinerary" on public.itinerary_items for delete to authenticated
using (created_by = (select auth.uid()) or exists (select 1 from public.trips t where t.id = trip_id and t.owner_id = (select auth.uid())));

create policy "Members read votes" on public.experience_votes for select to authenticated
using (exists (select 1 from public.itinerary_items i where i.id = itinerary_item_id));
create policy "Members vote for themselves" on public.experience_votes for insert to authenticated
with check (user_id = (select auth.uid()) and exists (select 1 from public.itinerary_items i where i.id = itinerary_item_id));
create policy "Members change their votes" on public.experience_votes for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Members remove their votes" on public.experience_votes for delete to authenticated using (user_id = (select auth.uid()));

grant usage on schema public to anon, authenticated;
grant select on public.experiences to anon;
grant select on public.experiences to authenticated;
grant select, insert, update, delete on public.profiles, public.trips, public.trip_members, public.itinerary_items, public.experience_votes to authenticated;
