begin;
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('83111111-1111-4111-8111-111111111111','roam-menu-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('83222222-2222-4222-8222-222222222222','roam-menu-member@example.invalid',now(),'authenticated','authenticated','{}'),
('83333333-3333-4333-8333-333333333331','roam-menu-outsider@example.invalid',now(),'authenticated','authenticated','{}');
set local role authenticated;
do $qa$
declare
 qa_owner constant uuid:='83111111-1111-4111-8111-111111111111';
 member_id constant uuid:='83222222-2222-4222-8222-222222222222';
 outsider_id constant uuid:='83333333-3333-4333-8333-333333333331';
 trip_value constant uuid:='a8311111-1111-4111-8111-111111111111';
 activity_value constant uuid:='a8311111-1111-4111-8111-111111111112';
 menu text:='https://restaurant.com/menu.pdf?lang=en';
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',qa_owner,'role','authenticated')::text,true);
 insert into public.trips(id,owner_id,title,destination) values(trip_value,qa_owner,'QA menu','Cartagena, Colombia');
 insert into public.trip_members(trip_id,user_id,role) values(trip_value,member_id,'member');
 insert into public.itinerary_items(id,trip_id,created_by,title) values(activity_value,trip_value,qa_owner,'QA restaurant');
 if not exists(select 1 from public.itinerary_items where id=activity_value and menu_url is null) then raise exception 'FAIL default menu'; end if;
 update public.itinerary_items set menu_url=menu where id=activity_value;
 if not exists(select 1 from public.itinerary_items where id=activity_value and menu_url=menu) then raise exception 'FAIL menu save'; end if;
 begin
   update public.itinerary_items set menu_url='javascript:alert(1)' where id=activity_value;
   raise exception 'FAIL unsafe menu';
 exception when check_violation then null; end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
 if not exists(select 1 from public.itinerary_items where id=activity_value and menu_url=menu) then raise exception 'FAIL member read'; end if;
 update public.itinerary_items set menu_url=null where id=activity_value;
 if found then raise exception 'FAIL unrelated member edit'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated')::text,true);
 if exists(select 1 from public.itinerary_items where id=activity_value) then raise exception 'FAIL outsider read'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',qa_owner,'role','authenticated')::text,true);
 update public.itinerary_items set menu_url=null where id=activity_value;
 if not exists(select 1 from public.itinerary_items where id=activity_value and menu_url is null) then raise exception 'FAIL remove menu'; end if;
end $qa$;
reset role;
select 'PASS: menu optional, save/edit/clear, HTTPS constraint, member visibility and outsider isolation' as result;
rollback;
