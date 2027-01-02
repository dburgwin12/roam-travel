begin;
-- Synthetic records only. Rollback all rows and assertions.
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('86111111-1111-4111-8111-111111111111','roam-multicity-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('86222222-2222-4222-8222-222222222222','roam-multicity-member@example.invalid',now(),'authenticated','authenticated','{}'),
('86333333-3333-4333-8333-333333333333','roam-multicity-co@example.invalid',now(),'authenticated','authenticated','{}'),
('86444444-4444-4444-8444-444444444444','roam-multicity-outsider@example.invalid',now(),'authenticated','authenticated','{}');
set local role authenticated;
do $qa$
declare
 owner_id constant uuid:='86111111-1111-4111-8111-111111111111';
 member_id constant uuid:='86222222-2222-4222-8222-222222222222';
 organizer_id constant uuid:='86333333-3333-4333-8333-333333333333';
 outsider_id constant uuid:='86444444-4444-4444-8444-444444444444';
 trip_id_value constant uuid:='a8666666-6666-4666-8666-666666666666';
 first_stay constant uuid:='a8611111-1111-4111-8111-111111111111';
 second_stay constant uuid:='a8622222-2222-4222-8222-222222222222';
 stops jsonb:='[{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","city":"Paris, France","start_date":"2027-06-01","end_date":"2027-06-04"},{"id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","city":"Rome, Italy","start_date":"2027-06-04","end_date":null}]';
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 insert into public.trips(id,owner_id,title,destination) values(trip_id_value,owner_id,'QA Europe','Europe');
 if not exists(select 1 from public.trips where id=trip_id_value and city_stops='[]') then raise exception 'FAIL legacy empty route';end if;
 update public.trips set city_stops=stops where id=trip_id_value;
 if not found then raise exception 'FAIL owner route write';end if;
 begin
   update public.trips set city_stops='[{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","city":"Paris","start_date":"2027-02-30","end_date":null}]' where id=trip_id_value;
   raise exception 'FAIL impossible date accepted';
 exception when check_violation then null;end;
 begin
   update public.trips set city_stops=stops||jsonb_build_array(stops->0) where id=trip_id_value;
   raise exception 'FAIL duplicate route id accepted';
 exception when check_violation then null;end;
 insert into public.trip_members(trip_id,user_id,role) values(trip_id_value,member_id,'member'),(trip_id_value,organizer_id,'member');
 update public.trip_members set role='co_organizer' where trip_id=trip_id_value and user_id=organizer_id;
 insert into public.trip_accommodations(id,trip_id,added_by,name,city,check_in,check_out)
 values(first_stay,trip_id_value,owner_id,'Paris stay','Paris, France','2027-06-01','2027-06-04');
 update public.trip_accommodations set status='confirmed' where id=first_stay;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
 if not exists(select 1 from public.trips where id=trip_id_value and city_stops=stops) then raise exception 'FAIL member route read';end if;
 update public.trips set city_stops='[]' where id=trip_id_value;
 if found then raise exception 'FAIL member route write';end if;
 insert into public.trip_accommodations(id,trip_id,added_by,name,city,check_in,check_out)
 values(second_stay,trip_id_value,member_id,'Rome stay','Rome, Italy','2027-06-04','2027-06-08');
 begin
   update public.trip_accommodations set status='confirmed' where id=second_stay;
   if found then raise exception 'FAIL member confirmed stay';end if;
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',organizer_id,'role','authenticated')::text,true);
 update public.trip_accommodations set status='confirmed' where id=second_stay;
 if not found then raise exception 'FAIL organizer confirmation';end if;
 if (select count(*) from public.trip_accommodations where trip_id=trip_id_value and status='confirmed')<>2 then raise exception 'FAIL two confirmed accommodations';end if;
 update public.trips set city_stops='[]' where id=trip_id_value;
 if found then raise exception 'FAIL coorganizer route write';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated')::text,true);
 if exists(select 1 from public.trips where id=trip_id_value) or exists(select 1 from public.trip_accommodations where trip_id=trip_id_value) then raise exception 'FAIL outsider read';end if;
 update public.trip_accommodations set city='Invalid' where id=first_stay;
 if found then raise exception 'FAIL outsider stay edit';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 update public.trips set city_stops=jsonb_build_array(stops->1,stops->0) where id=trip_id_value;
 if (select city_stops->0->>'city' from public.trips where id=trip_id_value)<>'Rome, Italy' then raise exception 'FAIL persistent order';end if;
 if (select count(*) from public.trip_accommodations where trip_id=trip_id_value and status='confirmed')<>2 then raise exception 'FAIL stays overwritten';end if;
end $qa$;
rollback;
