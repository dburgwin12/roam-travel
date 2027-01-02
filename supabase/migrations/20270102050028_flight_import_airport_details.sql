-- Optional airport-specific itinerary information. Do not store source files.
alter table public.trip_flights
  add column departure_terminal text check(departure_terminal is null or (char_length(btrim(departure_terminal)) between 1 and 30 and departure_terminal !~ '[<>@[:cntrl:]]')),
  add column arrival_terminal text check(arrival_terminal is null or (char_length(btrim(arrival_terminal)) between 1 and 30 and arrival_terminal !~ '[<>@[:cntrl:]]')),
  add column departure_gate text check(departure_gate is null or (char_length(btrim(departure_gate)) between 1 and 30 and departure_gate !~ '[<>@[:cntrl:]]')),
  add column arrival_gate text check(arrival_gate is null or (char_length(btrim(arrival_gate)) between 1 and 30 and arrival_gate !~ '[<>@[:cntrl:]]'));
grant update(departure_terminal,arrival_terminal,departure_gate,arrival_gate) on public.trip_flights to authenticated;
-- Existing terminal field remains backward compatible. Existing policies and
-- membership lock apply to every write; same transaction as private code.
create function public.roam_save_flight_details(
  p_id uuid,p_trip_id uuid,p_direction text,p_airline text,p_flight_number text,
  p_origin_iata text,p_destination_iata text,p_departure_date date,p_departure_time time without time zone,
  p_arrival_date date,p_arrival_time time without time zone,p_terminal text,
  p_departure_terminal text,p_arrival_terminal text,p_departure_gate text,p_arrival_gate text,
  p_share_with_group boolean,p_confirmation_code text
) returns uuid language plpgsql security invoker set search_path='' as $$
declare saved_id uuid;
begin
  saved_id:=public.roam_save_flight(p_id,p_trip_id,p_direction,p_airline,p_flight_number,
    p_origin_iata,p_destination_iata,p_departure_date,p_departure_time,
    p_arrival_date,p_arrival_time,p_terminal,p_share_with_group,p_confirmation_code);
  update public.trip_flights set
    departure_terminal=nullif(pg_catalog.btrim(p_departure_terminal),''),
    arrival_terminal=nullif(pg_catalog.btrim(p_arrival_terminal),''),
    departure_gate=nullif(pg_catalog.btrim(p_departure_gate),''),
    arrival_gate=nullif(pg_catalog.btrim(p_arrival_gate),'')
  where id=saved_id and trip_id=p_trip_id and traveler_id=auth.uid();
  if not found then raise exception 'Only the flight owner can edit it' using errcode='42501';end if;
  return saved_id;
end $$;
revoke all on function public.roam_save_flight_details(uuid,uuid,text,text,text,text,text,date,time without time zone,date,time without time zone,text,text,text,text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.roam_save_flight_details(uuid,uuid,text,text,text,text,text,date,time without time zone,date,time without time zone,text,text,text,text,text,boolean,text) to authenticated;

create or replace function public.roam_flight_board_snapshot(p_trip_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select pg_catalog.jsonb_build_object(
    'people',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(p) order by p.user_id)
      from roam_private.flight_roster(p_trip_id) p),'[]'::jsonb),
    'flights',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(f) order by f.direction,f.arrival_date,f.arrival_time,f.id)
      from (select id,trip_id,traveler_id,direction,airline,flight_number,origin_iata,destination_iata,
        departure_date,departure_time,arrival_date,arrival_time,terminal,departure_terminal,arrival_terminal,departure_gate,arrival_gate,share_with_group,created_at,updated_at
        from public.trip_flights where trip_id=p_trip_id) f),'[]'::jsonb)
  )where roam_private.flight_member(p_trip_id,auth.uid());
$$;
