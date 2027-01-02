begin;
-- Synthetic fixtures, rolled back; no real reservations or accounts.
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('78200000-0000-4000-8000-000000000001','flight-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('78200000-0000-4000-8000-000000000002','flight-member@example.invalid',now(),'authenticated','authenticated','{}'),
('78200000-0000-4000-8000-000000000003','flight-peer@example.invalid',now(),'authenticated','authenticated','{}'),
('78200000-0000-4000-8000-000000000004','flight-outsider@example.invalid',now(),'authenticated','authenticated','{}');
update public.profiles set display_name='Synthetic Host' where id='78200000-0000-4000-8000-000000000001';
update public.profiles set display_name='Synthetic Traveler' where id='78200000-0000-4000-8000-000000000002';
update public.profiles set display_name='do-not-share@example.invalid' where id='78200000-0000-4000-8000-000000000003';
insert into public.trips(id,owner_id,title) values('78210000-0000-4000-8000-000000000001','78200000-0000-4000-8000-000000000001','Flight QA');
insert into public.trip_members(trip_id,user_id,role) values
('78210000-0000-4000-8000-000000000001','78200000-0000-4000-8000-000000000002','member'),
('78210000-0000-4000-8000-000000000001','78200000-0000-4000-8000-000000000003','member');

set local role authenticated;
do $qa$
declare
  owner_id constant uuid:='78200000-0000-4000-8000-000000000001';
  member_id constant uuid:='78200000-0000-4000-8000-000000000002';
  peer_id constant uuid:='78200000-0000-4000-8000-000000000003';
  outsider_id constant uuid:='78200000-0000-4000-8000-000000000004';
  trip constant uuid:='78210000-0000-4000-8000-000000000001';
  flight constant uuid:='78220000-0000-4000-8000-000000000001';
  invalid_flight constant uuid:='78220000-0000-4000-8000-000000000002';
  snap jsonb;
  denied boolean;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
  if public.roam_save_flight(flight,trip,'arrival','Test Airline','AA123','DFW','CTG',
    '2027-06-11','09:15','2027-06-11','15:45','2',false,'TEST42')<>flight
  then raise exception 'FAIL flight save';end if;
  if public.roam_my_flight_confirmation(trip,flight) is distinct from 'TEST42' then raise exception 'FAIL own private code';end if;
  -- Imported airport details participate in the same transaction as the private code.
  perform public.roam_save_flight_details(flight,trip,'arrival','Test Airline','AA123','DFW','CTG',
    '2027-06-11','09:15','2027-06-11','15:45','2','D','2','D22','A10',false,'TEST42');
  snap:=public.roam_flight_board_snapshot(trip);
  if snap->'flights'->0->>'departure_gate' is distinct from 'D22' or snap->'flights'->0->>'arrival_terminal' is distinct from '2' or snap::text like '%TEST42%' then
    raise exception 'FAIL imported gate and terminal snapshot';end if;
  denied:=false;
  begin
    perform public.roam_save_flight_details(flight,trip,'arrival','Test Airline','AA123','DFW','CTG',
      '2027-06-11','09:15','2027-06-11','15:45','2','D','2','bad@email.invalid','A10',true,'TEST99');
  exception when check_violation then denied:=true;end;
  if not denied or public.roam_my_flight_confirmation(trip,flight) is distinct from 'TEST42'
    or exists(select 1 from public.trip_flights where id=flight and share_with_group) then raise exception 'FAIL invalid gate resulted in partial save';end if;

  denied:=false;
  begin perform 1 from roam_private.trip_flight_confirmations;
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL authenticated direct access to private code table';end if;
  snap:=public.roam_flight_board_snapshot(trip);
  if jsonb_array_length(snap->'people')<>3 or jsonb_array_length(snap->'flights')<>1
    or snap::text like '%TEST42%' or snap::text like '%do-not-share@example.invalid%' or snap::text like '%confirmation_code%'
  then raise exception 'FAIL private snapshot or name filtering';end if;

  -- Atomicity: a failed private-code validation cannot create a flight.
  denied:=false;
  begin
    perform public.roam_save_flight(invalid_flight,trip,'arrival','Test Airline','AA124','DFW','CTG',
      '2027-06-11','09:15','2027-06-11','15:45',null,false,'bad private value');
  exception when invalid_parameter_value then denied:=true;end;
  if not denied or exists(select 1 from public.trip_flights f where f.id=invalid_flight)then raise exception 'FAIL invalid secret saved partial flight';end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  if exists(select 1 from public.trip_flights f where f.id=flight)
    or jsonb_array_length(public.roam_flight_board_snapshot(trip)->'flights')<>0 then raise exception 'FAIL trip owner saw private flight';end if;
  denied:=false;
  begin perform public.roam_my_flight_confirmation(trip,flight);
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL trip owner read code';end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
  perform public.roam_save_flight(flight,trip,'arrival','Test Airline','AA123','DFW','CTG',
    '2027-06-11','09:15','2027-06-11','15:45','2',true,'TEST42');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',peer_id,'role','authenticated')::text,true);
  snap:=public.roam_flight_board_snapshot(trip);
  if jsonb_array_length(snap->'flights')<>1 or snap::text like '%TEST42%' then raise exception 'FAIL shared snapshot privacy';end if;
  denied:=false;
  begin perform public.roam_my_flight_confirmation(trip,flight);
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL peer read code';end if;
  update public.trip_flights set airline='Other airline' where id=flight;
  if found then raise exception 'FAIL peer edited another flight';end if;
  delete from public.trip_flights where id=flight;
  if found then raise exception 'FAIL peer deleted another flight';end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  if not exists(select 1 from public.trip_flights f where f.id=flight and f.share_with_group)then raise exception 'FAIL opted-in flight not visible';end if;
  update public.trip_flights set airline='Other airline' where id=flight;
  if found then raise exception 'FAIL trip owner edited another flight';end if;
  delete from public.trip_flights where id=flight;
  if found then raise exception 'FAIL trip owner deleted another flight';end if;
  denied:=false;
  begin perform public.roam_save_flight(flight,trip,'arrival','Wrong owner','AA123','DFW','CTG','2027-06-11','09:15','2027-06-11','15:45','2',true,'TEST00');
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL organizer RPC altered another flight';end if;
  denied:=false;
  begin
    perform public.roam_save_flight_details(flight,trip,'arrival','Wrong owner','AA123','DFW','CTG',
      '2027-06-11','09:15','2027-06-11','15:45','2','D','2','D22','A10',true,'TEST00');
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL organizer imported details into another flight';end if;


  perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated')::text,true);
  if public.roam_flight_board_snapshot(trip) is not null or exists(select 1 from public.trip_flights f where f.trip_id=trip)then raise exception 'FAIL outsider board read';end if;
  denied:=false;
  begin perform public.roam_save_flight(invalid_flight,trip,'arrival','Test Airline','AA125','DFW','CTG','2027-06-11','09:15','2027-06-11','15:45',null,true,null);
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL outsider could create flight';end if;

  -- Removing a traveler removes both directions of access and revokes sharing.
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  delete from public.trip_members where trip_id=trip and user_id=member_id;
  if not found then raise exception 'FAIL member removal';end if;
  if exists(select 1 from public.trip_flights f where f.id=flight)then raise exception 'FAIL removed traveler flight visible';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
  if public.roam_flight_board_snapshot(trip) is not null or exists(select 1 from public.trip_flights f where f.id=flight)then raise exception 'FAIL removed traveler board read';end if;
  denied:=false;
  begin perform public.roam_my_flight_confirmation(trip,flight);
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL removed traveler code read';end if;

  -- A legitimate later re-invitation/rejoin cannot expose old flights until
  -- the traveler deliberately opts in again.
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  insert into public.trip_members(trip_id,user_id,role)values(trip,member_id,'member');
  if exists(select 1 from public.trip_flights f where f.id=flight)then raise exception 'FAIL rejoin automatically republished flight';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
  if not exists(select 1 from public.trip_flights f where f.id=flight and not f.share_with_group)then raise exception 'FAIL rejoined own private flight';end if;
  if public.roam_my_flight_confirmation(trip,flight) is distinct from 'TEST42' then raise exception 'FAIL original private code';end if;
  -- Owner can deliberately clear the optional code, then save a different one.
  perform public.roam_save_flight(flight,trip,'arrival','Test Airline','AA123','DFW','CTG','2027-06-11','09:15','2027-06-11','15:45','2',false,null);
  if public.roam_my_flight_confirmation(trip,flight) is not null then raise exception 'FAIL code clear';end if;
  perform public.roam_save_flight(flight,trip,'arrival','Test Airline','AA123','DFW','CTG','2027-06-11','09:15','2027-06-11','15:45','2',false,'TEST43');
  delete from public.trip_flights where id=flight;
  if not found then raise exception 'FAIL owner delete';end if;
end $qa$;
set local role anon;
do $$declare denied boolean:=false;begin
  begin perform public.roam_flight_board_snapshot('78210000-0000-4000-8000-000000000001');
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL anonymous flight board RPC';end if;
  denied:=false;
  begin perform 1 from public.trip_flights;
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL anonymous flight table read';end if;
end$$;
reset role;
do $$begin
  if exists(select 1 from roam_private.trip_flight_confirmations where flight_id='78220000-0000-4000-8000-000000000001')
  then raise exception 'FAIL private code did not cascade on flight deletion';end if;
  raise notice 'PASS: structured flight atomicity, privacy, editing, removed-member rejoin and code cascade';
end$$;
select 'PASS: flight atomicity, private confirmation separation, anon and outsider boundaries, removal and cascade' as result;
rollback;
