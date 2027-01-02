-- Preserve every existing trip and property. Route stops are ordered in an atomic
-- private trip JSON value; prior trips remain unchanged with an empty route.
create function public.roam_valid_city_stops(stops jsonb) returns boolean
language plpgsql immutable security invoker set search_path = '' as $$
declare stop jsonb; seen text[] := array[]::text[]; arrival date; departure date; raw_id text;
begin
  if stops is null or jsonb_typeof(stops) <> 'array' then return false; end if;
  if jsonb_array_length(stops) > 20 then return false; end if;
  for stop in select value from jsonb_array_elements(stops) loop
    if jsonb_typeof(stop) <> 'object' then return false; end if;
    if not (stop ?& array['id','city','start_date','end_date']) or
       (stop - array['id','city','start_date','end_date']) <> '{}'::jsonb then return false; end if;
    if jsonb_typeof(stop->'city') <> 'string' or char_length(btrim(stop->>'city')) not between 1 and 200
       or char_length(stop->>'city') > 200 then return false; end if;
    if jsonb_typeof(stop->'id') <> 'string' then return false; end if;
    raw_id := lower(stop->>'id');
    if raw_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or raw_id = any(seen) then return false; end if;
    seen := array_append(seen,raw_id);
    arrival:=null; departure:=null;
    if stop->'start_date' <> 'null'::jsonb then
      if jsonb_typeof(stop->'start_date') <> 'string' or stop->>'start_date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return false; end if;
      arrival := (stop->>'start_date')::date;
    end if;
    if stop->'end_date' <> 'null'::jsonb then
      if jsonb_typeof(stop->'end_date') <> 'string' or stop->>'end_date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return false; end if;
      departure := (stop->>'end_date')::date;
    end if;
    if arrival is not null and departure is not null and departure<arrival then return false; end if;
  end loop;
  return true;
exception when invalid_datetime_format or datetime_field_overflow then return false;
end $$;
revoke all on function public.roam_valid_city_stops(jsonb) from public, anon;
grant execute on function public.roam_valid_city_stops(jsonb) to authenticated, service_role;
alter table public.trips add column city_stops jsonb not null default '[]'::jsonb
  constraint valid_trip_city_stops check (public.roam_valid_city_stops(city_stops));
alter table public.trip_accommodations add column city text
  constraint valid_accommodation_city check (city is null or (char_length(city)<=200 and char_length(btrim(city))>0));

-- More than one confirmed lodging is intentional, including parallel rooms or
-- different dates/cities. Keep existing status, membership and editor policies,
-- and the money ledger's distinct source-stay identity intact.
drop index public.one_confirmed_accommodation_per_trip;
