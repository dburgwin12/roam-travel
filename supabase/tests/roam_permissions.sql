begin;
-- Synthetic fixtures, rolled back even on success. No real user emails or data.
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data)
values
('11111111-1111-4111-8111-111111111111','roam-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('22222222-2222-4222-8222-222222222222','roam-co@example.invalid',now(),'authenticated','authenticated','{}'),
('33333333-3333-4333-8333-333333333333','roam-member@example.invalid',now(),'authenticated','authenticated','{}'),
('44444444-4444-4444-8444-444444444444','roam-outsider@example.invalid',now(),'authenticated','authenticated','{}'),
('55555555-5555-4555-8555-555555555555','roam-unconfirmed@example.invalid',null,'authenticated','authenticated','{}');
set local role authenticated;
do $qa$
declare
  owner_id constant uuid := '11111111-1111-4111-8111-111111111111';
  co_id constant uuid := '22222222-2222-4222-8222-222222222222';
  member_id constant uuid := '33333333-3333-4333-8333-333333333333';
  outsider_id constant uuid := '44444444-4444-4444-8444-444444444444';
  unconfirmed_id constant uuid := '55555555-5555-4555-8555-555555555555';
  trip constant uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  item constant uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  stay constant uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  n integer;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated','email','roam-owner@example.invalid')::text,true);
  if not exists(select 1 from public.profiles where id=owner_id) then raise exception 'FAIL profile trigger'; end if;
  insert into public.trips(id,owner_id,title,destination) values(trip,owner_id,'QA Cartagena','Cartagena, Colombia');
  if not exists(select 1 from public.trips where id=trip) then raise exception 'FAIL owner trip read'; end if;
  update public.trips set destination='QA destination' where id=trip;
  if not found then raise exception 'FAIL owner trip edit'; end if;
  insert into public.trip_invitations(trip_id,email,invited_by) values(trip,'roam-member@example.invalid',owner_id),(trip,'roam-co@example.invalid',owner_id),(trip,'roam-unconfirmed@example.invalid',owner_id);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated','email','roam-outsider@example.invalid')::text,true);
  if exists(select 1 from public.trips where id=trip) then raise exception 'FAIL outsider trip read'; end if;
  if exists(select 1 from public.trip_invitations where trip_id=trip) then raise exception 'FAIL outsider invite read'; end if;
  begin
    insert into public.trip_members(trip_id,user_id,role) values(trip,outsider_id,'member');
    raise exception 'FAIL outsider joined';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',unconfirmed_id,'role','authenticated','email','roam-unconfirmed@example.invalid')::text,true);
  if exists(select 1 from public.trip_invitations where trip_id=trip) then raise exception 'FAIL unconfirmed invite visible'; end if;
  begin
    insert into public.trip_members(trip_id,user_id,role) values(trip,unconfirmed_id,'member');
    raise exception 'FAIL unconfirmed joined';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated','email','roam-member@example.invalid')::text,true);
  if not exists(select 1 from public.trip_invitations where trip_id=trip) then raise exception 'FAIL invitee read'; end if;
  begin
    insert into public.trip_members(trip_id,user_id,role) values(trip,member_id,'co_organizer');
    raise exception 'FAIL self elevated join';
  exception when insufficient_privilege then null; end;
  insert into public.trip_members(trip_id,user_id,role) values(trip,member_id,'member');
  if not exists(select 1 from public.trips where id=trip) then raise exception 'FAIL joined trip visibility'; end if;
  update public.trips set title='Unauthorized' where id=trip;
  if found then raise exception 'FAIL member edited trip'; end if;
  update public.trip_members set role='co_organizer' where trip_id=trip and user_id=member_id;
  if found then raise exception 'FAIL member elevated'; end if;
  begin
    insert into public.trip_invitations(trip_id,email,invited_by) values(trip,'roam-outsider@example.invalid',member_id);
    raise exception 'FAIL member invitation';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.itinerary_items(trip_id,title,created_by,status) values(trip,'Invalid approval',member_id,'approved');
    raise exception 'FAIL member direct approval';
  exception when insufficient_privilege then null; end;
  insert into public.itinerary_items(id,trip_id,title,created_by) values(item,trip,'QA boat trip',member_id);
  insert into public.experience_votes(itinerary_item_id,user_id,choice) values(item,member_id,'yes');
  update public.experience_votes set choice='maybe' where itinerary_item_id=item and user_id=member_id;
  if not found then raise exception 'FAIL vote maybe'; end if;
  update public.experience_votes set choice='no' where itinerary_item_id=item and user_id=member_id;
  if not found then raise exception 'FAIL vote no'; end if;
  update public.experience_votes set choice='yes' where itinerary_item_id=item and user_id=member_id;
  begin
    update public.itinerary_items set status='approved' where id=item;
    if found then raise exception 'FAIL member approval'; end if;
  exception when insufficient_privilege then null; end;
  begin
    insert into public.trip_accommodations(trip_id,added_by,name,status) values(trip,member_id,'Invalid lodging','confirmed');
    raise exception 'FAIL member direct stay confirmation';
  exception when insufficient_privilege then null; end;
  insert into public.trip_accommodations(id,trip_id,added_by,name) values(stay,trip,member_id,'QA accommodation');
  begin
    update public.trip_accommodations set status='confirmed' where id=stay;
    if found then raise exception 'FAIL member confirmed lodging'; end if;
  exception when insufficient_privilege then null; end;
  update public.itinerary_items set price_amount=95,price_currency='USD',location='Cartagena Bay' where id=item;
  if not found then raise exception 'FAIL creator cannot edit pending activity details'; end if;
  update public.trip_accommodations set total_price=2400,bedrooms=4,bathrooms=2.5,guest_capacity=8 where id=stay;
  if not found then raise exception 'FAIL creator cannot edit pending stay details'; end if;
  insert into public.personal_bookings(trip_id,user_id,kind,title,share_with_group) values(trip,member_id,'flight','QA private flight',false),(trip,member_id,'ticket','QA shared ticket',true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',co_id,'role','authenticated','email','roam-co@example.invalid')::text,true);
  insert into public.trip_members(trip_id,user_id,role) values(trip,co_id,'member');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated','email','roam-owner@example.invalid')::text,true);
  update public.trip_members set role='co_organizer' where trip_id=trip and user_id=co_id;
  if not found then raise exception 'FAIL owner role update'; end if;
  select count(*) into n from public.trip_members where trip_id=trip;
  if n<>2 then raise exception 'FAIL owner roster: %',n; end if;
  if exists(select 1 from public.personal_bookings where trip_id=trip and title='QA private flight') then raise exception 'FAIL private booking exposed'; end if;
  if not exists(select 1 from public.personal_bookings where trip_id=trip and title='QA shared ticket') then raise exception 'FAIL shared booking hidden'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',co_id,'role','authenticated','email','roam-co@example.invalid')::text,true);
  update public.trips set title='Unauthorized co edit' where id=trip;
  if found then raise exception 'FAIL co-organizer edited owner settings'; end if;
  update public.itinerary_items set status='approved' where id=item;
  if not found then raise exception 'FAIL organizer approval'; end if;
  if not exists(select 1 from public.itinerary_items where id=item and reviewed_by=co_id and reviewed_at is not null) then raise exception 'FAIL approval audit'; end if;
  update public.trip_accommodations set status='confirmed' where id=stay;
  if not found then raise exception 'FAIL organizer confirms lodging'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated','email','roam-member@example.invalid')::text,true);
  update public.itinerary_items set price_amount=2 where id=item;
  if found then raise exception 'FAIL member can alter approved itinerary price'; end if;
  update public.trip_accommodations set total_price=2 where id=stay;
  if found then raise exception 'FAIL member can alter confirmed stay price'; end if;
  delete from public.itinerary_items where id=item;
  if found then raise exception 'FAIL member deleted confirmed itinerary'; end if;
  if not exists(select 1 from public.trip_accommodations where id=stay and status='confirmed') then raise exception 'FAIL confirmed stay hidden'; end if;
  -- Confirmed accommodation is unique; a second suggestion cannot be confirmed.
  insert into public.trip_accommodations(trip_id,added_by,name) values(trip,member_id,'Second QA accommodation');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',co_id,'role','authenticated','email','roam-co@example.invalid')::text,true);
  begin
    update public.trip_accommodations set status='confirmed' where trip_id=trip and name='Second QA accommodation';
    raise exception 'FAIL multiple confirmed properties';
  exception when unique_violation then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated','email','roam-owner@example.invalid')::text,true);
  delete from public.trip_members where trip_id=trip and user_id=member_id;
  if not found then raise exception 'FAIL remove member'; end if;
  if not exists(select 1 from public.trip_invitations where trip_id=trip and email='roam-member@example.invalid' and revoked_at is not null) then raise exception 'FAIL old invite not revoked'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated','email','roam-member@example.invalid')::text,true);
  if exists(select 1 from public.trips where id=trip) or exists(select 1 from public.trip_invitations where trip_id=trip) then raise exception 'FAIL removed member retains access'; end if;
  begin
    insert into public.trip_members(trip_id,user_id,role) values(trip,member_id,'member');
    raise exception 'FAIL removed member replayed old invitation';
  exception when insufficient_privilege then null; end;
  delete from public.experience_votes where itinerary_item_id=item and user_id=member_id;
  if found then raise exception 'FAIL removed member deleted vote'; end if;
  delete from public.itinerary_items where id=item;
  if found then raise exception 'FAIL removed member deleted itinerary'; end if;
  -- A revoked invite can be replaced explicitly by the owner.
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated','email','roam-owner@example.invalid')::text,true);
  insert into public.trip_invitations(trip_id,email,invited_by) values(trip,'roam-member@example.invalid',owner_id);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated','email','roam-member@example.invalid')::text,true);
  insert into public.trip_members(trip_id,user_id,role) values(trip,member_id,'member');
  if not exists(select 1 from public.trips where id=trip) then raise exception 'FAIL newly invited member cannot rejoin'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated','email','roam-outsider@example.invalid')::text,true);
  if exists(select 1 from public.itinerary_items where id=item) or exists(select 1 from public.trip_accommodations where id=stay) or exists(select 1 from public.personal_bookings where trip_id=trip) or exists(select 1 from public.experience_votes where itinerary_item_id=item) then raise exception 'FAIL outsider reads private records'; end if;
end $qa$;
reset role;
select 'PASS: profile trigger, owner trip creation/edit, invitation email and confirmed-email boundary, member join and visibility, member restrictions, votes yes/maybe/no, organizer approval and audit, lodging confirmation, private/shared bookings, outsider isolation, single confirmed lodging, member removal/replay denial and re-invitation' as result;
rollback;
