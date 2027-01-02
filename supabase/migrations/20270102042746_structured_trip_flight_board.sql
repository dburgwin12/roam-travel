-- Structured flight board; no live status, external bookings, or shared
-- confirmation codes. Dates/times are local at the respective airports.
create function roam_private.flight_member(p_trip_id uuid,p_user_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and p_user_id is not null and exists (
    select 1 from public.trips t where t.id=p_trip_id
    and (t.owner_id=auth.uid() or exists(select 1 from public.trip_members m where m.trip_id=t.id and m.user_id=auth.uid()))
    and (t.owner_id=p_user_id or exists(select 1 from public.trip_members m where m.trip_id=t.id and m.user_id=p_user_id))
  );
$$;
revoke all on function roam_private.flight_member(uuid,uuid) from public,anon,authenticated;
grant execute on function roam_private.flight_member(uuid,uuid) to authenticated;

create function roam_private.flight_roster(p_trip_id uuid)
returns table(user_id uuid,display_name text)
language sql stable security definer set search_path='' as $$
  select ids.user_id,
    case when position('@' in p.display_name)>0 or p.display_name ~ '[<>[:cntrl:]]' then ''
      else pg_catalog.left(pg_catalog.btrim(coalesce(p.display_name,'')),60) end
  from (
    select t.owner_id as user_id from public.trips t where t.id=p_trip_id
    union select m.user_id from public.trip_members m where m.trip_id=p_trip_id
  ) ids join public.profiles p on p.id=ids.user_id
  where roam_private.flight_member(p_trip_id,auth.uid())
  order by ids.user_id;
$$;
revoke all on function roam_private.flight_roster(uuid) from public,anon,authenticated;
grant execute on function roam_private.flight_roster(uuid) to authenticated;

create table public.trip_flights (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  traveler_id uuid not null references public.profiles(id) on delete cascade,
  direction text not null check(direction in ('arrival','departure')),
  airline text not null check(char_length(btrim(airline)) between 1 and 80 and airline !~ '[<>@[:cntrl:]]'),
  flight_number text not null check(flight_number ~ '^[A-Z0-9]{2,3}[0-9]{1,4}[A-Z]?$' and flight_number ~ '^[A-Z0-9]{0,2}[A-Z]'),
  origin_iata text not null check(origin_iata ~ '^[A-Z]{3}$'),
  destination_iata text not null check(destination_iata ~ '^[A-Z]{3}$'),
  departure_date date not null check(departure_date between date '1900-01-01' and date '2200-12-31'),
  departure_time time without time zone not null check(extract(second from departure_time)=0 and departure_time<time '24:00'),
  arrival_date date not null check(arrival_date between date '1900-01-01' and date '2200-12-31'),
  arrival_time time without time zone not null check(extract(second from arrival_time)=0 and arrival_time<time '24:00'),
  terminal text check(terminal is null or (char_length(btrim(terminal)) between 1 and 30 and terminal !~ '[<>@[:cntrl:]]')),
  share_with_group boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(origin_iata<>destination_iata)
  -- Do not compare local arrival/departure chronology across time zones.
);
create index trip_flights_trip_traveler_idx on public.trip_flights(trip_id,traveler_id);
create index trip_flights_shared_arrivals_idx on public.trip_flights(trip_id,destination_iata,arrival_date,arrival_time) where share_with_group and direction='arrival';
create index trip_flights_traveler_idx on public.trip_flights(traveler_id);

alter table public.trip_flights enable row level security;
revoke all on public.trip_flights from public,anon,authenticated;
grant select,delete on public.trip_flights to authenticated;
grant insert(id,trip_id,traveler_id,direction,airline,flight_number,origin_iata,destination_iata,departure_date,departure_time,arrival_date,arrival_time,terminal,share_with_group) on public.trip_flights to authenticated;
grant update(direction,airline,flight_number,origin_iata,destination_iata,departure_date,departure_time,arrival_date,arrival_time,terminal,share_with_group) on public.trip_flights to authenticated;

create policy "Current travelers read own or opted-in flights" on public.trip_flights for select to authenticated
using (roam_private.flight_member(trip_id,traveler_id) and (traveler_id=(select auth.uid()) or share_with_group));
create policy "Travelers create own flights" on public.trip_flights for insert to authenticated
with check (traveler_id=(select auth.uid()) and roam_private.flight_member(trip_id,traveler_id));
create policy "Travelers update own flights" on public.trip_flights for update to authenticated
using (traveler_id=(select auth.uid()) and roam_private.flight_member(trip_id,traveler_id))
with check (traveler_id=(select auth.uid()) and roam_private.flight_member(trip_id,traveler_id));
create policy "Travelers delete own flights" on public.trip_flights for delete to authenticated
using (traveler_id=(select auth.uid()) and roam_private.flight_member(trip_id,traveler_id));

-- Hold a key-share lock on the traveler's membership through writes so a
-- concurrent removal either waits and revokes the share afterwards, or wins
-- first and causes the save to fail. Rejoining cannot resurrect a share from a
-- racing create. Only the actor's own membership may be locked by this helper.
create function roam_private.lock_own_flight_membership(p_trip_id uuid,p_traveler_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare owner_id uuid;
begin
  if auth.uid() is null or auth.uid() is distinct from p_traveler_id then
    raise exception 'Only the flight traveler may save it' using errcode='42501';
  end if;
  select t.owner_id into owner_id from public.trips t where t.id=p_trip_id for key share;
  if not found then raise exception 'Trip unavailable' using errcode='42501';end if;
  if owner_id<>p_traveler_id then
    perform 1 from public.trip_members m where m.trip_id=p_trip_id and m.user_id=p_traveler_id for key share;
    if not found then raise exception 'Trip membership required' using errcode='42501';end if;
  end if;
end;
$$;
revoke all on function roam_private.lock_own_flight_membership(uuid,uuid) from public,anon,authenticated;
grant execute on function roam_private.lock_own_flight_membership(uuid,uuid) to authenticated;

create function roam_private.guard_trip_flight()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if TG_OP='UPDATE' then
    if (new.id,new.trip_id,new.traveler_id,new.created_at) is distinct from (old.id,old.trip_id,old.traveler_id,old.created_at) then
      raise exception 'Flight identity may not be changed' using errcode='42501';
    end if;
  else
    new.created_at:=pg_catalog.clock_timestamp();
  end if;
  -- Membership-removal trigger (private definer) may unshare another
  -- traveler's row; ordinary RLS writes can only come from the owner.
  if TG_OP='INSERT' or auth.uid()=new.traveler_id then
    perform roam_private.lock_own_flight_membership(new.trip_id,new.traveler_id);
  end if;
  new.airline:=pg_catalog.btrim(new.airline);
  new.terminal:=nullif(pg_catalog.btrim(new.terminal),'');
  new.updated_at:=pg_catalog.clock_timestamp();
  return new;
end;
$$;
revoke all on function roam_private.guard_trip_flight() from public,anon,authenticated;
create trigger guard_trip_flight before insert or update on public.trip_flights
for each row execute function roam_private.guard_trip_flight();

-- When access is removed, hide old flight rows and explicitly revoke sharing.
-- Returning by a later invitation must not automatically re-publish old plans.
create function roam_private.unshare_removed_member_flights()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.trip_flights set share_with_group=false
    where trip_id=old.trip_id and traveler_id=old.user_id and share_with_group;
  return old;
end;
$$;
revoke all on function roam_private.unshare_removed_member_flights() from public,anon,authenticated;
create trigger unshare_removed_member_flights after delete on public.trip_members
for each row execute function roam_private.unshare_removed_member_flights();

-- Optional booking codes have no column in the public flight table and are not
-- available via PostgREST relationship embedding or any shared board response.
-- The private schema is not an exposed API schema; RLS and revocations are
-- defense in depth. Only the explicitly scoped helpers below can read/write.
create table roam_private.trip_flight_confirmations (
  flight_id uuid primary key references public.trip_flights(id) on delete cascade,
  confirmation_code text not null check(confirmation_code ~ '^[A-Z0-9-]{3,20}$'),
  updated_at timestamptz not null default now()
);
alter table roam_private.trip_flight_confirmations enable row level security;
revoke all on roam_private.trip_flight_confirmations from public,anon,authenticated;

create function roam_private.own_flight_confirmation(p_trip_id uuid,p_flight_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare
  code text;
begin
  if not roam_private.flight_member(p_trip_id,auth.uid()) or not exists(
    select 1 from public.trip_flights f where f.id=p_flight_id and f.trip_id=p_trip_id and f.traveler_id=auth.uid()
  )then raise exception 'Only the flight owner may access its private code' using errcode='42501';end if;
  select c.confirmation_code into code from roam_private.trip_flight_confirmations c where c.flight_id=p_flight_id;
  return code;
end;
$$;
revoke all on function roam_private.own_flight_confirmation(uuid,uuid) from public,anon,authenticated;
grant execute on function roam_private.own_flight_confirmation(uuid,uuid) to authenticated;

create function roam_private.save_own_flight_confirmation(p_trip_id uuid,p_flight_id uuid,p_confirmation_code text)
returns void language plpgsql security definer set search_path='' as $$
begin
  -- Lock the exact owned flight row while updating its secret. This also
  -- prevents a concurrent deletion/reassignment race.
  if not roam_private.flight_member(p_trip_id,auth.uid()) then
    raise exception 'Only current travelers can edit their private flight code' using errcode='42501';
  end if;
  perform roam_private.lock_own_flight_membership(p_trip_id,auth.uid());
  perform 1 from public.trip_flights f where f.id=p_flight_id and f.trip_id=p_trip_id and f.traveler_id=auth.uid() for update;
  if not found then raise exception 'Only the flight owner may edit its private code' using errcode='42501';end if;
  if p_confirmation_code is null or p_confirmation_code='' then
    delete from roam_private.trip_flight_confirmations where flight_id=p_flight_id;
  else
    -- Fixed error text; never raise with the supplied reservation code.
    if p_confirmation_code !~ '^[A-Z0-9-]{3,20}$' then raise exception 'Invalid private confirmation code' using errcode='22023';end if;
    insert into roam_private.trip_flight_confirmations(flight_id,confirmation_code,updated_at)
      values(p_flight_id,p_confirmation_code,pg_catalog.clock_timestamp())
      on conflict(flight_id)do update set confirmation_code=excluded.confirmation_code,updated_at=excluded.updated_at;
  end if;
end;
$$;
revoke all on function roam_private.save_own_flight_confirmation(uuid,uuid,text) from public,anon,authenticated;
grant execute on function roam_private.save_own_flight_confirmation(uuid,uuid,text) to authenticated;

create function public.roam_my_flight_confirmation(p_trip_id uuid,p_flight_id uuid)
returns text language sql stable security invoker set search_path='' as $$
  select roam_private.own_flight_confirmation(p_trip_id,p_flight_id);
$$;
revoke all on function public.roam_my_flight_confirmation(uuid,uuid) from public,anon,authenticated;
grant execute on function public.roam_my_flight_confirmation(uuid,uuid) to authenticated;

-- Atomic save of structured flight and optional private code. Wrapper writes
-- the flight with invoker RLS; private helper rechecks traveler identity.
-- Returned value is only the flight ID, never the code.
create function public.roam_save_flight(
  p_id uuid,p_trip_id uuid,p_direction text,p_airline text,p_flight_number text,
  p_origin_iata text,p_destination_iata text,p_departure_date date,p_departure_time time without time zone,
  p_arrival_date date,p_arrival_time time without time zone,p_terminal text,
  p_share_with_group boolean,p_confirmation_code text
) returns uuid language plpgsql security invoker set search_path='' as $$
declare saved_id uuid;
begin
  if p_id is null or not roam_private.flight_member(p_trip_id,auth.uid())then
    raise exception 'Only current trip travelers may save flights' using errcode='42501';
  end if;
  perform roam_private.lock_own_flight_membership(p_trip_id,auth.uid());
  if p_confirmation_code is not null and p_confirmation_code<>'' and p_confirmation_code !~ '^[A-Z0-9-]{3,20}$' then
    raise exception 'Invalid private confirmation code' using errcode='22023';
  end if;
  insert into public.trip_flights as flight(
    id,trip_id,traveler_id,direction,airline,flight_number,origin_iata,destination_iata,
    departure_date,departure_time,arrival_date,arrival_time,terminal,share_with_group
  ) values(
    p_id,p_trip_id,auth.uid(),p_direction,p_airline,p_flight_number,p_origin_iata,p_destination_iata,
    p_departure_date,p_departure_time,p_arrival_date,p_arrival_time,p_terminal,p_share_with_group
  ) on conflict(id) do update set
    direction=excluded.direction,airline=excluded.airline,flight_number=excluded.flight_number,
    origin_iata=excluded.origin_iata,destination_iata=excluded.destination_iata,
    departure_date=excluded.departure_date,departure_time=excluded.departure_time,
    arrival_date=excluded.arrival_date,arrival_time=excluded.arrival_time,terminal=excluded.terminal,
    share_with_group=excluded.share_with_group
  where flight.trip_id=p_trip_id and flight.traveler_id=auth.uid()
  returning id into saved_id;
  if saved_id is null then raise exception 'Only the flight owner can edit it' using errcode='42501';end if;
  perform roam_private.save_own_flight_confirmation(p_trip_id,saved_id,p_confirmation_code);
  return saved_id;
end;
$$;
revoke all on function public.roam_save_flight(uuid,uuid,text,text,text,text,text,date,time without time zone,date,time without time zone,text,boolean,text) from public,anon,authenticated;
grant execute on function public.roam_save_flight(uuid,uuid,text,text,text,text,text,date,time without time zone,date,time without time zone,text,boolean,text) to authenticated;

-- Explicit safe columns only. One statement gives a consistent snapshot of
-- all visible flights and scoped names without PostgREST max-row truncation.
create function public.roam_flight_board_snapshot(p_trip_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select pg_catalog.jsonb_build_object(
    'people',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(p) order by p.user_id)
      from roam_private.flight_roster(p_trip_id) p),'[]'::jsonb),
    'flights',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(f) order by f.direction,f.arrival_date,f.arrival_time,f.id)
      from (select id,trip_id,traveler_id,direction,airline,flight_number,origin_iata,destination_iata,
        departure_date,departure_time,arrival_date,arrival_time,terminal,share_with_group,created_at,updated_at
        from public.trip_flights where trip_id=p_trip_id) f),'[]'::jsonb)
  )where roam_private.flight_member(p_trip_id,auth.uid());
$$;
revoke all on function public.roam_flight_board_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.roam_flight_board_snapshot(uuid) to authenticated;

-- Flight records and optional secret table are fetched on demand, never
-- broadcast via Realtime. Remove explicit inclusion if configured; refuse a
-- publication configuration that cannot exclude these private rows.
do $$
declare record_table record;
begin
  for record_table in select pubname,schemaname,tablename from pg_catalog.pg_publication_tables
    where pubname='supabase_realtime' and ((schemaname='public' and tablename='trip_flights')
    or (schemaname='roam_private' and tablename='trip_flight_confirmations'))
  loop
    if exists(select 1 from pg_catalog.pg_publication where pubname=record_table.pubname and puballtables)
      or exists(select 1 from pg_catalog.pg_publication p join pg_catalog.pg_publication_namespace pn on pn.pnpubid=p.oid
        join pg_catalog.pg_namespace n on n.oid=pn.pnnspid where p.pubname=record_table.pubname and n.nspname=record_table.schemaname)then
      raise exception 'Flight data requires exclusion from shared Realtime publication';
    end if;
    execute pg_catalog.format('alter publication %I drop table %I.%I',record_table.pubname,record_table.schemaname,record_table.tablename);
  end loop;
end $$;

