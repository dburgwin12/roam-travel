begin;
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('61111111-1111-4111-8111-111111111111','roam-qa-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('62222222-2222-4222-8222-222222222222','roam-qa-expired@example.invalid',now(),'authenticated','authenticated','{}'),
('63333333-3333-4333-8333-333333333333','roam-qa-revoked@example.invalid',now(),'authenticated','authenticated','{}');
insert into public.trips(id,owner_id,title) values('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee','61111111-1111-4111-8111-111111111111','QA invitation expiration');
insert into public.trip_invitations(trip_id,email,invited_by,expires_at,revoked_at) values
('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee','roam-qa-expired@example.invalid','61111111-1111-4111-8111-111111111111',now()-interval '1 day',null),
('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee','roam-qa-revoked@example.invalid','61111111-1111-4111-8111-111111111111',now()+interval '1 day',now());
set local role authenticated;
do $qa$
declare
 trip constant uuid := 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
 expired_id constant uuid := '62222222-2222-4222-8222-222222222222';
 revoked_id constant uuid := '63333333-3333-4333-8333-333333333333';
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',expired_id,'role','authenticated','email','roam-qa-expired@example.invalid')::text,true);
 if exists(select 1 from public.trip_invitations where trip_id=trip) then raise exception 'FAIL expired invitation visible'; end if;
 begin
   insert into public.trip_members(trip_id,user_id,role) values(trip,expired_id,'member');
   raise exception 'FAIL expired invitation accepted';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',revoked_id,'role','authenticated','email','roam-qa-revoked@example.invalid')::text,true);
 if exists(select 1 from public.trip_invitations where trip_id=trip) then raise exception 'FAIL revoked invite visible'; end if;
 begin
   insert into public.trip_members(trip_id,user_id,role) values(trip,revoked_id,'member');
   raise exception 'FAIL revoked invitation accepted';
 exception when insufficient_privilege then null; end;
end $qa$;
reset role;
select 'PASS: expired and revoked invitations cannot be viewed or accepted' as result;
rollback;
