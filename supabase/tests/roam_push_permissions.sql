begin;
-- Synthetic only. The test config and recipients roll back. No network calls.
insert into roam_private.push_dispatch_config(singleton,dispatch_hash)
values(true,pg_catalog.sha256(pg_catalog.convert_to(repeat('a',64),'UTF8')))
on conflict(singleton) do update set dispatch_hash=excluded.dispatch_hash;
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('79200000-0000-4000-8000-000000000001','roam-push-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('79200000-0000-4000-8000-000000000002','roam-push-member@example.invalid',now(),'authenticated','authenticated','{}'),
('79200000-0000-4000-8000-000000000003','roam-push-outsider@example.invalid',now(),'authenticated','authenticated','{}');
set local role authenticated;
do $qa$
declare
 owner_id constant uuid:='79200000-0000-4000-8000-000000000001';
 member_id constant uuid:='79200000-0000-4000-8000-000000000002';
 outsider_id constant uuid:='79200000-0000-4000-8000-000000000003';
 trip constant uuid:='79210000-0000-4000-8000-000000000001';
 notice_id uuid;
 another_notice uuid;
 n integer;
 denied boolean;
 fake_endpoint constant text:='https://fcm.googleapis.com/fcm/send/roam_synthetic_test_never_send';
 secret constant text:=repeat('a',64);
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 insert into public.trips(id,owner_id,title) values(trip,owner_id,'QA synthetic push');
 insert into public.trip_members(trip_id,user_id,role) values(trip,member_id,'member');
 insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body)
 values(trip,owner_id,gen_random_uuid(),'announcement','Synthetic announcement') returning id into notice_id;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated')::text,true);
 denied:=false;begin
 insert into public.trip_push_subscriptions(trip_id,user_id,endpoint,p256dh,auth_key)
 values(trip,outsider_id,fake_endpoint,'B'||repeat('a',86),repeat('a',22));
 exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Outsider opted into another trip';end if;
 denied:=false;begin
 perform * from public.claim_roam_announcement_push(trip,notice_id,secret);
 exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Outsider can dispatch';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
 insert into public.trip_push_subscriptions(trip_id,user_id,endpoint,p256dh,auth_key)
 values(trip,member_id,fake_endpoint,'B'||repeat('a',86),repeat('a',22));
 if not exists(select 1 from public.trip_push_subscriptions where endpoint=fake_endpoint) then raise exception 'Member cannot manage own subscription';end if;
 denied:=false;begin
 perform * from public.claim_roam_announcement_push(trip,notice_id,secret);
 exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Member can dispatch';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 if exists(select 1 from public.trip_push_subscriptions where endpoint=fake_endpoint) then raise exception 'Owner can read other subscription';end if;
 denied:=false;begin
 perform * from public.claim_roam_announcement_push(trip,notice_id,repeat('b',64));
 exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Wrong dispatch secret accepted';end if;
 select count(*) into n from public.claim_roam_announcement_push(trip,notice_id,secret);
 if n<>1 then raise exception 'Expected one opted-in recipient, got %',n;end if;
 select count(*) into n from public.claim_roam_announcement_push(trip,notice_id,secret);
 if n<>0 then raise exception 'Dispatch duplicated';end if;
 delete from public.trip_members where trip_id=trip and user_id=member_id;
 insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body)
 values(trip,owner_id,gen_random_uuid(),'announcement','QA after removal') returning id into another_notice;
 select count(*) into n from public.claim_roam_announcement_push(trip,another_notice,secret);
 if n<>0 then raise exception 'Removed member retained push access';end if;
end $qa$;
select 'PASS: private opt-in, outsider denial, server secret, author and organizer authorization, idempotent dispatch and removed-member exclusion' as result;
rollback;
