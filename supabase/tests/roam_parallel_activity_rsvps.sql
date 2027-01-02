begin;
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('87111111-1111-4111-8111-111111111111','roam-board-owner@example.invalid',now(),'authenticated','authenticated','{"full_name":"Trip Owner"}'),
('87222222-2222-4222-8222-222222222222','roam-board-member@example.invalid',now(),'authenticated','authenticated','{"full_name":"Member A"}'),
('87333333-3333-4333-8333-333333333333','roam-board-other@example.invalid',now(),'authenticated','authenticated','{"full_name":"Member B"}'),
('87444444-4444-4444-8444-444444444444','roam-board-outsider@example.invalid',now(),'authenticated','authenticated','{}');
update public.profiles set display_name=case id when '87111111-1111-4111-8111-111111111111'::uuid then 'Trip Owner' when '87222222-2222-4222-8222-222222222222'::uuid then 'Member A' when '87333333-3333-4333-8333-333333333333'::uuid then 'Member B' end where id in ('87111111-1111-4111-8111-111111111111','87222222-2222-4222-8222-222222222222','87333333-3333-4333-8333-333333333333');
set local role authenticated;
do $qa$
declare
 owner_id constant uuid:='87111111-1111-4111-8111-111111111111';
 member_id constant uuid:='87222222-2222-4222-8222-222222222222';
 other_id constant uuid:='87333333-3333-4333-8333-333333333333';
 outsider_id constant uuid:='87444444-4444-4444-8444-444444444444';
 trip_id_value constant uuid:='a8777777-7777-4777-8777-777777777777';
 act_a constant uuid:='a8711111-1111-4111-8111-111111111111';
 act_b constant uuid:='a8722222-2222-4222-8222-222222222222';
 act_c constant uuid:='a8733333-3333-4333-8333-333333333333';
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 insert into public.trips(id,owner_id,title,destination) values(trip_id_value,owner_id,'QA itinerary','Japan');
 insert into public.trip_members(trip_id,user_id,role) values(trip_id_value,member_id,'member'),(trip_id_value,other_id,'member');
 insert into public.itinerary_items(id,trip_id,title,created_by,city,scheduled_date,scheduled_start_time,scheduled_end_time) values
 (act_a,trip_id_value,'Dinner A',owner_id,'Tokyo, Japan','2027-06-01','19:00','20:30'),
 (act_b,trip_id_value,'Dinner B',owner_id,'Tokyo, Japan','2027-06-01','19:00','21:00'),
 (act_c,trip_id_value,'Rejected activity',owner_id,null,null,null,null);
 update public.itinerary_items set status='approved' where id in(act_a,act_b);
 update public.itinerary_items set status='rejected' where id=act_c;
 if (select count(*) from public.itinerary_items where trip_id=trip_id_value and status='approved' and scheduled_start_time='19:00')<>2 then raise exception 'FAIL concurrent plans';end if;
 begin
   update public.itinerary_items set scheduled_end_time='18:00' where id=act_a;
   raise exception 'FAIL reversed time accepted';exception when check_violation then null;end;
 begin
   update public.itinerary_items set scheduled_date=null where id=act_b;
   raise exception 'FAIL time without date accepted';exception when check_violation then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
 insert into public.experience_votes(itinerary_item_id,user_id,choice) values(act_a,member_id,'yes');
 insert into public.experience_votes(itinerary_item_id,user_id,choice) values(act_a,member_id,'maybe') on conflict(itinerary_item_id,user_id) do update set choice='maybe';
 if not exists(select 1 from public.experience_votes where itinerary_item_id=act_a and user_id=member_id and choice='maybe') then raise exception 'FAIL approved RSVP change';end if;
 begin
   insert into public.experience_votes(itinerary_item_id,user_id,choice) values(act_b,other_id,'yes');
   raise exception 'FAIL vote impersonation accepted';exception when insufficient_privilege then null;end;
 begin
   insert into public.experience_votes(itinerary_item_id,user_id,choice) values(act_c,member_id,'yes');
   raise exception 'FAIL rejected vote accepted';exception when insufficient_privilege then null;end;
 begin
   update public.itinerary_items set status='rejected' where id=act_a;
   if found then raise exception 'FAIL member rejected activity';end if;
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',other_id,'role','authenticated')::text,true);
 insert into public.experience_votes(itinerary_item_id,user_id,choice) values(act_b,other_id,'yes');
 update public.experience_votes set choice='no' where itinerary_item_id=act_a and user_id=member_id;
 if found then raise exception 'FAIL edited other RSVP';end if;
 if (select count(*) from public.roam_money_roster(trip_id_value))<>3 or not exists(select 1 from public.roam_money_roster(trip_id_value) r where r.user_id=owner_id and r.display_name='Trip Owner') or not exists(select 1 from public.roam_money_roster(trip_id_value) r where r.user_id=member_id and r.display_name='Member A') then raise exception 'FAIL private roster';end if;
 if (select count(*) from public.experience_votes where itinerary_item_id in(act_a,act_b))<>2 then raise exception 'FAIL subgroup RSVP visibility';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated')::text,true);
 if exists(select 1 from public.roam_money_roster(trip_id_value)) or exists(select 1 from public.experience_votes where itinerary_item_id in(act_a,act_b)) then raise exception 'FAIL outsider itinerary data';end if;
 begin
   insert into public.experience_votes(itinerary_item_id,user_id,choice) values(act_a,outsider_id,'yes');
   raise exception 'FAIL outsider RSVP';exception when insufficient_privilege then null;end;
end $qa$;
rollback;
