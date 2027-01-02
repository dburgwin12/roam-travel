-- This test is isolated in a transaction and uses only synthetic users/trips.
begin;
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('9c000001-1111-4111-8111-111111111111','roam-hotel-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('9c000002-2222-4222-8222-222222222222','roam-hotel-outsider@example.invalid',now(),'authenticated','authenticated','{}');
insert into public.trips(id,owner_id,title) values
('9d000001-aaaa-4aaa-8aaa-aaaaaaaaaaaa','9c000001-1111-4111-8111-111111111111','QA hotel accommodation');
set local role authenticated;
do $qa$
declare
  trip constant uuid:='9d000001-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  owner_id constant uuid:='9c000001-1111-4111-8111-111111111111';
  outsider constant uuid:='9c000002-2222-4222-8222-222222222222';
  candidate text;
  hotel_id uuid;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  insert into public.trip_accommodations(trip_id,added_by,name,listing_url) values(trip,owner_id,'QA Airbnb','https://www.airbnb.com/rooms/1234567');
  insert into public.trip_accommodations(trip_id,added_by,name,accommodation_type,room_count,listing_url)
    values(trip,owner_id,'QA Hotel','hotel',2,'https://www.booking.com/hotel/us/sample-hotel.en-us.html') returning id into hotel_id;
  insert into public.trip_accommodations(trip_id,added_by,name,accommodation_type,listing_url)
    values(trip,owner_id,'QA Hotel Hilton','hotel','https://www.hilton.com/en/hotels/sample-hotel/'),
          (trip,owner_id,'QA Hotel Site','other','https://sample-hotel.example.com/');
  if not exists(select 1 from public.trip_accommodations a where a.id=hotel_id and a.accommodation_type='hotel' and a.room_count=2 and a.bedrooms is null and a.guest_capacity is null) then raise exception 'FAIL separate room count';end if;
  if not exists(select 1 from public.trip_accommodations a where a.trip_id=trip and a.name='QA Airbnb' and a.accommodation_type='airbnb') then raise exception 'FAIL Airbnb default';end if;
  foreach candidate in array array[
    'https://www.booking.com/confirmation.en-us.html?token=secret',
    'https://www.booking.com/hotel/us/sample-hotel.html?booking_id=secret',
    'https://www.booking.com/hotel/us/sample-hotel.html#secret',
    'https://www.hilton.com/en/book/reservation/12345',
    'https://secure.booking.com/',
    'https://booking.com/',
    'https://www.airbnb.com/rooms/1234567',
    'https://sample-hotel.example.com/private/bookings/secret',
    'https://user:password@sample-hotel.example.com/',
    'https://localhost/',
    'https://127.0.0.1/',
    'https://www.booking.com.evil.example/hotel/us/sample-hotel.html'
  ] loop
    begin
      update public.trip_accommodations set listing_url=candidate where id=hotel_id;
      raise exception 'FAIL invalid property link accepted';
    exception when check_violation then null;end;
  end loop;
  begin update public.trip_accommodations set room_count=0 where id=hotel_id;raise exception 'FAIL zero room count';exception when check_violation then null;end;
  begin update public.trip_accommodations set accommodation_type='unknown' where id=hotel_id;raise exception 'FAIL unknown accommodation type';exception when check_violation then null;end;
  begin update public.trip_accommodations set accommodation_type='airbnb' where id=hotel_id;raise exception 'FAIL hotel listing saved as Airbnb';exception when check_violation then null;end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
  if exists(select 1 from public.trip_accommodations a where a.trip_id=trip) then raise exception 'FAIL outsider hotel access';end if;
  begin
    insert into public.trip_accommodations(trip_id,added_by,name,accommodation_type,room_count) values(trip,outsider,'Unauthorized hotel','hotel',1);
    raise exception 'FAIL outsider hotel insertion';
  exception when insufficient_privilege then null;end;
end $qa$;
reset role;
select 'PASS: hotel room counts, type-specific public links, private URL rejection and trip RLS' as result;
rollback;
