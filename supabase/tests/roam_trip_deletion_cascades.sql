begin;
-- Actual Roam schema: create one synthetic trip with each child record type,
-- then invoke exact-name-confirmed deletion. No real travelers or Storage data.
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('f8110000-0000-4000-8000-000000000001','cascade-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('f8110000-0000-4000-8000-000000000002','cascade-member@example.invalid',now(),'authenticated','authenticated','{}');
insert into public.trips(id,owner_id,title,destination) values
('f8120000-0000-4000-8000-000000000001','f8110000-0000-4000-8000-000000000001','Cascade QA','Example'),
('f8120000-0000-4000-8000-000000000002','f8110000-0000-4000-8000-000000000001','Other QA','Example');
insert into public.trip_members(trip_id,user_id,role) values
('f8120000-0000-4000-8000-000000000001','f8110000-0000-4000-8000-000000000002','member');
set local role authenticated;
do $qa$
declare host constant uuid:='f8110000-0000-4000-8000-000000000001';
guest constant uuid:='f8110000-0000-4000-8000-000000000002';
trip constant uuid:='f8120000-0000-4000-8000-000000000001';
other constant uuid:='f8120000-0000-4000-8000-000000000002';
activity constant uuid:='f8130000-0000-4000-8000-000000000001';
flight constant uuid:='f8140000-0000-4000-8000-000000000001';
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',host,'email','cascade-owner@example.invalid','role','authenticated')::text,true);
  insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body) values(trip,host,gen_random_uuid(),'message','Synthetic chat'),(other,host,gen_random_uuid(),'message','Other trip chat');
  insert into public.trip_chat_read_cursors(trip_id,user_id,last_read_sequence)values(trip,host,1);
  insert into public.trip_accommodations(trip_id,added_by,name)values(trip,host,'Synthetic stay');
  insert into public.itinerary_items(id,trip_id,title,created_by)values(activity,trip,'Synthetic activity',host);
  insert into public.trip_invitations(trip_id,email,invited_by)values(trip,'cascade-invite@example.invalid',host);
  perform public.create_trip_share_invite(trip);
  insert into public.trip_money_expenses(trip_id,payer_id,title,kind,currency,amount_cents,split_mode,shares)
  values(trip,host,'Synthetic meal','expense','USD',100,'custom',jsonb_build_array(jsonb_build_object('user_id',guest,'amount_cents',100)));
  insert into public.trip_push_subscriptions(trip_id,user_id,endpoint,p256dh,auth_key)values(trip,host,'https://example.invalid/test',repeat('a',87),repeat('b',22));
  perform set_config('request.jwt.claims',jsonb_build_object('sub',guest,'email','cascade-member@example.invalid','role','authenticated')::text,true);
  insert into public.personal_bookings(trip_id,user_id,kind,title)values(trip,guest,'flight','Synthetic ticket');
  insert into public.experience_votes(itinerary_item_id,user_id,choice)values(activity,guest,'yes');
  insert into public.trip_money_settlements(trip_id,payer_id,recipient_id,created_by,purpose,currency,amount_cents)
  values(trip,guest,host,guest,'payment','USD',50);
  perform public.roam_save_flight_details(flight,trip,'arrival','Test Airline','AA123','DFW','CTG','2027-06-11','09:15','2027-06-11','15:45','2','D','2','D22','A10',true,'TEST42');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',host,'role','authenticated')::text,true);
  if public.roam_begin_trip_deletion(trip,'Cascade QA')<>'[]'::jsonb then raise exception 'Unexpected fixture photos';end if;
  if public.roam_finish_trip_deletion(trip,'Cascade QA')<>trip then raise exception 'Exact cascade delete failed';end if;
end $qa$;
reset role;
do $qa$
declare trip constant uuid:='f8120000-0000-4000-8000-000000000001';
other constant uuid:='f8120000-0000-4000-8000-000000000002';
activity constant uuid:='f8130000-0000-4000-8000-000000000001';
flight constant uuid:='f8140000-0000-4000-8000-000000000001';
begin
  if exists(select 1 from public.trips where id=trip)
  or exists(select 1 from public.trip_members where trip_id=trip)
  or exists(select 1 from public.trip_chat_messages where trip_id=trip)
  or exists(select 1 from roam_private.trip_chat_counters where trip_id=trip)
  or exists(select 1 from public.trip_chat_read_cursors where trip_id=trip)
  or exists(select 1 from public.trip_accommodations where trip_id=trip)
  or exists(select 1 from public.itinerary_items where trip_id=trip)
  or exists(select 1 from public.experience_votes where itinerary_item_id=activity)
  or exists(select 1 from public.trip_invitations where trip_id=trip)
  or exists(select 1 from roam_private.trip_share_invites where trip_id=trip)
  or exists(select 1 from public.trip_money_expenses where trip_id=trip)
  or exists(select 1 from public.trip_money_settlements where trip_id=trip)
  or exists(select 1 from public.trip_push_subscriptions where trip_id=trip)
  or exists(select 1 from public.trip_flights where trip_id=trip)
  or exists(select 1 from roam_private.trip_flight_confirmations where flight_id=flight)
  or exists(select 1 from public.personal_bookings where trip_id=trip)
  or exists(select 1 from roam_private.trip_deletions where trip_id=trip)then raise exception 'Trip-scoped dependent record did not cascade';end if;
  if not exists(select 1 from public.trips where id=other) or not exists(select 1 from public.trip_chat_messages where trip_id=other)
  or not exists(select 1 from auth.users where id='f8110000-0000-4000-8000-000000000001')then raise exception 'Unrelated trip or user account affected';end if;
end $qa$;
select 'PASS: dependent records, private invites/chat/flight codes, money, subscriptions, other trips and accounts unaffected' as result;
rollback;
