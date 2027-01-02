begin;
-- Synthetic identities and trip only; no file upload or real user records.
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('81111111-1111-4111-8111-111111111111','roam-cover-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('82222222-2222-4222-8222-222222222222','roam-cover-member@example.invalid',now(),'authenticated','authenticated','{}'),
('83333333-3333-4333-8333-333333333333','roam-cover-outsider@example.invalid',now(),'authenticated','authenticated','{}');
set local role authenticated;
do $qa$
declare
 qa_owner constant uuid:='81111111-1111-4111-8111-111111111111';
 member_id constant uuid:='82222222-2222-4222-8222-222222222222';
 outsider_id constant uuid:='83333333-3333-4333-8333-333333333333';
 trip_id_value constant uuid:='a8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 another constant uuid:='b8bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 cover text;
 attribution jsonb := '{"title":"QA photo","artist":"QA photographer","license":"CC BY-SA 3.0","source":"https://commons.wikimedia.org/wiki/File:QA.jpg","licenseUrl":"https://creativecommons.org/licenses/by-sa/3.0/"}'::jsonb;
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',qa_owner,'role','authenticated')::text,true);
 insert into public.trips(id,owner_id,title,destination) values(trip_id_value,qa_owner,'QA private cover','Paris, France'),(another,qa_owner,'QA other trip','Lisbon, Portugal');
 if not exists(select 1 from public.trips where id=trip_id_value and cover_mode='default' and cover_image_path is null) then raise exception 'FAIL default cover';end if;
 insert into public.trip_members(trip_id,user_id,role) values(trip_id_value,member_id,'member');
 cover:=trip_id_value::text||'/'||qa_owner::text||'/cover-12345678-1234-4234-8234-123456789012.jpg';
 update public.trips set cover_image_path=cover,cover_mode='automatic',cover_photo_attribution=attribution,cover_destination='Paris, France' where id=trip_id_value;
 if not found then raise exception 'FAIL owner sets automatic cover';end if;
 begin
   update public.trips set cover_image_path=another::text||'/'||qa_owner::text||'/cover-12345678-1234-4234-8234-123456789012.jpg' where id=trip_id_value;
   raise exception 'FAIL cross-trip path accepted';
 exception when check_violation then null;end;
 begin
   update public.trips set cover_image_path=trip_id_value::text||'/'||member_id::text||'/cover-12345678-1234-4234-8234-123456789012.jpg' where id=trip_id_value;
   raise exception 'FAIL non-owner photo path accepted';
 exception when check_violation then null;end;
 begin
   update public.trips set cover_photo_attribution=attribution||'{"licenseUrl":"https://invalid.example/license"}'::jsonb where id=trip_id_value;
   raise exception 'FAIL unapproved license link accepted';
 exception when check_violation then null;end;
 begin
   update public.trips set cover_mode='automatic',cover_photo_attribution=null where id=trip_id_value;
   raise exception 'FAIL missing automatic attribution accepted';
 exception when check_violation then null;end;

 perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
 if not exists(select 1 from public.trips where id=trip_id_value and cover_image_path=cover) then raise exception 'FAIL member cover read';end if;
 update public.trips set cover_mode='none',cover_image_path=null,cover_photo_attribution=null,cover_destination=null where id=trip_id_value;
 if found then raise exception 'FAIL member changed cover';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated')::text,true);
 if exists(select 1 from public.trips where id=trip_id_value) then raise exception 'FAIL outsider cover read';end if;
 update public.trips set cover_mode='none',cover_image_path=null,cover_photo_attribution=null,cover_destination=null where id=trip_id_value;
 if found then raise exception 'FAIL outsider changed cover';end if;

 perform set_config('request.jwt.claims',jsonb_build_object('sub',qa_owner,'role','authenticated')::text,true);
 update public.trips set cover_mode='manual',cover_image_path=cover,cover_photo_attribution=null,cover_destination=null where id=trip_id_value;
 update public.trips set destination='Tokyo, Japan' where id=trip_id_value;
 if not exists(select 1 from public.trips where id=trip_id_value and cover_mode='manual' and cover_image_path=cover) then raise exception 'FAIL manual cover was lost on destination edit';end if;
 update public.trips set cover_mode='none',cover_image_path=null,cover_photo_attribution=null,cover_destination=null where id=trip_id_value;
 if not exists(select 1 from public.trips where id=trip_id_value and cover_mode='none' and cover_image_path is null) then raise exception 'FAIL owner removes cover';end if;
end $qa$;
reset role;
select 'PASS: private owner cover updates and path/license validation, current member read, outsider isolation, preserved manual cover, removal' as result;
rollback;
