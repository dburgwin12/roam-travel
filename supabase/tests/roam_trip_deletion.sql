begin;
-- Test only synthetic fixture rows on an isolated database. In production use
-- the actual Storage API for file removal, never SQL.
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('f8010000-0000-4000-8000-000000000001','delete-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('f8010000-0000-4000-8000-000000000002','delete-member@example.invalid',now(),'authenticated','authenticated','{}'),
('f8010000-0000-4000-8000-000000000003','delete-outsider@example.invalid',now(),'authenticated','authenticated','{}');
insert into public.trips(id,owner_id,title,destination)values
('f8020000-0000-4000-8000-000000000001','f8010000-0000-4000-8000-000000000001','Synthetic trip A','Example'),
('f8020000-0000-4000-8000-000000000002','f8010000-0000-4000-8000-000000000001','Synthetic trip B','Example');
insert into public.trip_members(trip_id,user_id,role)values
('f8020000-0000-4000-8000-000000000001','f8010000-0000-4000-8000-000000000002','member');
-- Synthetic metadata only, no actual stored objects. The SQL delete statements
-- below simulate storage service's authenticated RLS check, not blob deletion.
insert into storage.objects(bucket_id,name)values
('roam-trip-photos','f8020000-0000-4000-8000-000000000001/f8010000-0000-4000-8000-000000000002/qa.jpg'),
('roam-trip-photos','f8020000-0000-4000-8000-000000000002/f8010000-0000-4000-8000-000000000001/qa.jpg');
set local role authenticated;
do $qa$
declare owner_id constant uuid:='f8010000-0000-4000-8000-000000000001';
member_id constant uuid:='f8010000-0000-4000-8000-000000000002';
outsider_id constant uuid:='f8010000-0000-4000-8000-000000000003';
trip_a constant uuid:='f8020000-0000-4000-8000-000000000001';
trip_b constant uuid:='f8020000-0000-4000-8000-000000000002';
paths jsonb; denied boolean;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
  denied:=false;begin perform public.roam_begin_trip_deletion(trip_a,'Synthetic trip A');exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Member began deletion';end if;
  if public.roam_trip_deletion_pending(trip_a) then raise exception 'Member saw owner deletion state';end if;
  denied:=false;begin perform public.roam_finish_trip_deletion(trip_a,'Synthetic trip A');exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Member finalized deletion';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated')::text,true);
  denied:=false;begin perform public.roam_begin_trip_deletion(trip_a,'Synthetic trip A');exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Outsider began deletion';end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  denied:=false;begin perform public.roam_begin_trip_deletion(trip_a,'Synthetic trip B');exception when invalid_parameter_value then denied:=true;end;
  if not denied then raise exception 'Wrong name began deletion';end if;
  delete from storage.objects where bucket_id='roam-trip-photos' and name=trip_a::text||'/'||member_id::text||'/qa.jpg';
  if found then raise exception 'Owner cleaned another member photo before confirmed deletion';end if;
  denied:=false;begin delete from public.trips where id=trip_a;exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Direct trip deletion bypassed confirmation';end if;
  paths:=public.roam_begin_trip_deletion(trip_a,'Synthetic trip A');
  if not public.roam_trip_deletion_pending(trip_a) then raise exception 'Owner pending state lost';end if;
  if public.roam_trip_deletion_pending(trip_b) then raise exception 'Wrong trip pending state';end if;
  if jsonb_array_length(paths)<>1 or paths->>0 is distinct from trip_a::text||'/'||member_id::text||'/qa.jpg' then raise exception 'Wrong exact-trip storage inventory';end if;
  denied:=false;begin perform public.roam_finish_trip_deletion(trip_a,'Synthetic trip A');exception when object_not_in_prerequisite_state then denied:=true;end;
  if not denied then raise exception 'Trip finalized before photo cleanup';end if;
  denied:=false;begin perform public.roam_finish_trip_deletion(trip_b,'Synthetic trip B');exception when invalid_parameter_value then denied:=true;end;
  if not denied then raise exception 'Other trip finalized without confirmation';end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
  if public.roam_trip_deletion_pending(trip_a) then raise exception 'Member saw owner pending state';end if;
  denied:=false;begin insert into storage.objects(bucket_id,name)values('roam-trip-photos',trip_a::text||'/'||member_id::text||'/late.jpg');exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Upload allowed during deletion';end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  delete from storage.objects where bucket_id='roam-trip-photos' and name=trip_a::text||'/'||member_id::text||'/qa.jpg';
  if not found then raise exception 'Owner unable to clean member photo';end if;
  if public.roam_begin_trip_deletion(trip_a,'Synthetic trip A')<>'[]'::jsonb then raise exception 'Photo inventory not empty after cleanup';end if;
  if public.roam_finish_trip_deletion(trip_a,'Synthetic trip A')<>trip_a then raise exception 'Deletion did not return exact trip ID';end if;
  if exists(select 1 from public.trips where id=trip_a) or not exists(select 1 from public.trips where id=trip_b) then raise exception 'Wrong trip deletion scope';end if;
end $qa$;
reset role;
do $$begin
  if exists(select 1 from public.trip_members where trip_id='f8020000-0000-4000-8000-000000000001')then raise exception 'Member cascade failed';end if;
  if exists(select 1 from roam_private.trip_deletions where trip_id='f8020000-0000-4000-8000-000000000001')then raise exception 'Deletion-job cascade failed';end if;
  if not exists(select 1 from storage.objects where bucket_id='roam-trip-photos' and name='f8020000-0000-4000-8000-000000000002/f8010000-0000-4000-8000-000000000001/qa.jpg')then raise exception 'Other trip photo removed';end if;
end $$;
select 'PASS: owner exact-name confirmation, member/outsider denial, scoped cleanup, interrupted retry, cascade, other trip preserved' as result;
rollback;
