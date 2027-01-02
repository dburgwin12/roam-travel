-- Transaction-scoped synthetic accounts only; every mutation rolls back.
begin;
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('8a000001-1111-4111-8111-111111111111','roam-share-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('8a000002-2222-4222-8222-222222222222','roam-share-guest1@example.invalid',now(),'authenticated','authenticated','{}'),
('8a000003-3333-4333-8333-333333333333','roam-share-guest2@example.invalid',now(),'authenticated','authenticated','{}'),
('8a000004-4444-4444-8444-444444444444','roam-share-unverified@example.invalid',null,'authenticated','authenticated','{}'),
('8a000005-5555-4555-8555-555555555555','roam-share-other-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('8a000006-6666-4666-8666-666666666666','roam-share-coorganizer@example.invalid',now(),'authenticated','authenticated','{}'),
('8a000007-7777-4777-8777-777777777777','roam-share-changed@example.invalid',now(),'authenticated','authenticated','{}');
insert into public.trips(id,owner_id,title) values
('8b111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa','8a000001-1111-4111-8111-111111111111','QA one-time invite private trip'),
('8b222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb','8a000005-5555-4555-8555-555555555555','QA unrelated trip');
insert into public.trip_members(trip_id,user_id,role) values
('8b111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa','8a000006-6666-4666-8666-666666666666','co_organizer');

-- Anonymous execution is denied for every exposed operation.
set local role anon;
do $qa$
begin
  begin
    perform public.get_trip_share_invite_status(repeat('a',64));
    raise exception 'FAIL anonymous RPC execution';
  exception when insufficient_privilege then null;end;
  begin
    perform public.request_trip_share_invite(repeat('a',64),'Anonymous');
    raise exception 'FAIL anonymous claim';
  exception when insufficient_privilege then null;end;
end $qa$;
reset role;
set local role authenticated;
do $qa$
declare
  trip constant uuid:='8b111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  other_trip constant uuid:='8b222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  owner_id constant uuid:='8a000001-1111-4111-8111-111111111111';
  guest1 constant uuid:='8a000002-2222-4222-8222-222222222222';
  guest2 constant uuid:='8a000003-3333-4333-8333-333333333333';
  unverified constant uuid:='8a000004-4444-4444-8444-444444444444';
  other_owner constant uuid:='8a000005-5555-4555-8555-555555555555';
  coorganizer constant uuid:='8a000006-6666-4666-8666-666666666666';
  changed_guest constant uuid:='8a000007-7777-4777-8777-777777777777';
  one record; denied_link record; revoked_link record; revoked_pending record;
  expires_open record; expires_pending record; changed_link record;
  result record; listed record;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  select * into one from public.create_trip_share_invite(trip);
  select * into denied_link from public.create_trip_share_invite(trip);
  select * into revoked_link from public.create_trip_share_invite(trip);
  select * into revoked_pending from public.create_trip_share_invite(trip);
  select * into expires_open from public.create_trip_share_invite(trip);
  select * into expires_pending from public.create_trip_share_invite(trip);
  select * into changed_link from public.create_trip_share_invite(trip);
  if one.token !~ '^[0-9a-f]{64}$' or one.token=denied_link.token or one.expires_at<=now() then raise exception 'FAIL generated token'; end if;
  if (select count(*) from public.list_trip_share_invites(trip))<>7 then raise exception 'FAIL owner list count';end if;
  if exists(select 1 from public.list_trip_share_invites(trip) x where to_jsonb(x) ? 'token' or to_jsonb(x) ? 'token_hash') then raise exception 'FAIL owner list returned token or hash';end if;
  begin perform 1 from roam_private.trip_share_invites;raise exception 'FAIL owner reads private table';exception when insufficient_privilege then null;end;
  select * into result from public.get_trip_share_invite_status(one.token);
  if result.status<>'already_member' or result.approved_trip_id<>trip then raise exception 'FAIL owner status';end if;
  select * into result from public.request_trip_share_invite(one.token,'Owner');
  if result.status<>'already_member' then raise exception 'FAIL owner claim consumed own link';end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',unverified,'role','authenticated','email_verified',true)::text,true);
  select * into result from public.request_trip_share_invite(one.token,'Unverified guest');
  if result.status<>'verification_required' or result.approved_trip_id is not null then raise exception 'FAIL unverified account claimed';end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',guest1,'role','authenticated','email','spoofed@example.invalid')::text,true);
  select * into result from public.get_trip_share_invite_status(one.token);
  if result.status<>'available' or result.approved_trip_id is not null then raise exception 'FAIL status leaked trip before claim';end if;
  if exists(select 1 from public.trips where id=trip) then raise exception 'FAIL outsider reads trip';end if;
  begin
    insert into public.trip_members(trip_id,user_id,role) values(trip,guest1,'member');
    raise exception 'FAIL outsider direct self-join';
  exception when insufficient_privilege then null;end;
  select * into result from public.request_trip_share_invite(one.token,'First Guest');
  if result.status<>'pending' or result.approved_trip_id is not null then raise exception 'FAIL pending status leaked trip';end if;
  select * into result from public.request_trip_share_invite(one.token,'Changed on replay');
  if result.status<>'pending' then raise exception 'FAIL same requester replay';end if;
  if exists(select 1 from public.trips where id=trip) or exists(select 1 from public.trip_members where trip_id=trip and user_id=guest1) then raise exception 'FAIL pending requester got membership';end if;
  begin perform public.list_trip_share_invites(trip);raise exception 'FAIL guest list';exception when insufficient_privilege then null;end;
  begin perform public.create_trip_share_invite(trip);raise exception 'FAIL guest create';exception when insufficient_privilege then null;end;
  begin perform public.decide_trip_share_invite(trip,one.id,true);raise exception 'FAIL guest approval';exception when insufficient_privilege then null;end;
  begin perform public.revoke_trip_share_invite(trip,one.id);raise exception 'FAIL guest revocation';exception when insufficient_privilege then null;end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',guest2,'role','authenticated')::text,true);
  select * into result from public.get_trip_share_invite_status(one.token);
  if result.status<>'unavailable' or result.approved_trip_id is not null then raise exception 'FAIL claimed token visible to second account';end if;
  select * into result from public.request_trip_share_invite(one.token,'Second Guest');
  if result.status<>'unavailable' or result.approved_trip_id is not null then raise exception 'FAIL claimant takeover';end if;
  select * into result from public.request_trip_share_invite(denied_link.token,'Second Guest');
  if result.status<>'pending' then raise exception 'FAIL second invite claim';end if;
  select * into result from public.request_trip_share_invite(revoked_pending.token,'Second Guest');
  if result.status<>'pending' then raise exception 'FAIL pending revoke setup';end if;
  select * into result from public.request_trip_share_invite(expires_pending.token,'Second Guest');
  if result.status<>'pending' then raise exception 'FAIL pending expiry setup';end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',changed_guest,'role','authenticated')::text,true);
  select * into result from public.request_trip_share_invite(changed_link.token,'Changing Email Guest');
  if result.status<>'pending' then raise exception 'FAIL changed email setup';end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',coorganizer,'role','authenticated')::text,true);
  begin perform public.list_trip_share_invites(trip);raise exception 'FAIL coorganizer list';exception when insufficient_privilege then null;end;
  begin perform public.decide_trip_share_invite(trip,one.id,true);raise exception 'FAIL coorganizer approval';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',other_owner,'role','authenticated')::text,true);
  begin perform public.decide_trip_share_invite(other_trip,one.id,true);raise exception 'FAIL cross-trip approval';exception when insufficient_privilege then null;end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  select * into listed from public.list_trip_share_invites(trip) where id=one.id;
  if listed.status<>'pending' or listed.requester_name<>'First Guest' or listed.requester_email<>'roam-share-guest1@example.invalid' then raise exception 'FAIL owner sees incorrect requester identity';end if;
  if public.decide_trip_share_invite(trip,one.id,true)<>'approved' or public.decide_trip_share_invite(trip,one.id,true)<>'approved' then raise exception 'FAIL owner approval idempotency';end if;
  if (select count(*) from public.trip_members where trip_id=trip and user_id=guest1 and role='member')<>1 then raise exception 'FAIL one transactional member';end if;
  if public.decide_trip_share_invite(trip,denied_link.id,false)<>'denied' then raise exception 'FAIL denial';end if;
  if public.revoke_trip_share_invite(trip,revoked_link.id)<>'revoked' or public.revoke_trip_share_invite(trip,revoked_pending.id)<>'revoked' then raise exception 'FAIL revoke';end if;
  begin perform public.decide_trip_share_invite(trip,revoked_pending.id,true);raise exception 'FAIL revoked pending approval';exception when insufficient_privilege then null;end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',guest1,'role','authenticated')::text,true);
  select * into result from public.get_trip_share_invite_status(one.token);
  if result.status<>'approved' or result.approved_trip_id<>trip or not exists(select 1 from public.trips where id=trip) then raise exception 'FAIL approval grants access';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',guest2,'role','authenticated')::text,true);
  select * into result from public.request_trip_share_invite(one.token,'Other Guest');
  if result.status<>'unavailable' then raise exception 'FAIL approved token replay by second account';end if;
  select * into result from public.get_trip_share_invite_status(denied_link.token);
  if result.status<>'denied' or result.approved_trip_id is not null then raise exception 'FAIL denied result';end if;
  select * into result from public.request_trip_share_invite(revoked_link.token,'Revoke test');
  if result.status<>'unavailable' then raise exception 'FAIL revoked open claim';end if;
  select * into result from public.request_trip_share_invite(revoked_pending.token,'Revoke test');
  if result.status<>'unavailable' then raise exception 'FAIL revoked pending claim';end if;
  if exists(select 1 from public.trips where id=trip) then raise exception 'FAIL denied/revoked member access';end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  delete from public.trip_members where trip_id=trip and user_id=guest1;
  begin perform public.decide_trip_share_invite(trip,one.id,true);raise exception 'FAIL removed member reapproved';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',guest1,'role','authenticated')::text,true);
  select * into result from public.request_trip_share_invite(one.token,'Removed');
  if result.status<>'unavailable' or exists(select 1 from public.trips where id=trip) then raise exception 'FAIL removed member replay';end if;

  perform set_config('roam.qa.expired_open_id',expires_open.id::text,true);
  perform set_config('roam.qa.expired_open_token',expires_open.token,true);
  perform set_config('roam.qa.expired_pending_id',expires_pending.id::text,true);
  perform set_config('roam.qa.expired_pending_token',expires_pending.token,true);
  perform set_config('roam.qa.changed_id',changed_link.id::text,true);
end $qa$;
reset role;
-- Change only this transaction's fictional test fixtures.
update roam_private.trip_share_invites set created_at=now()-interval '2 days',expires_at=now()-interval '1 day'
where id in(current_setting('roam.qa.expired_open_id')::uuid,current_setting('roam.qa.expired_pending_id')::uuid);
update auth.users set email='roam-share-email-changed@example.invalid' where id='8a000007-7777-4777-8777-777777777777';
set local role authenticated;
do $qa$
declare result record;
trip constant uuid:='8b111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub','8a000003-3333-4333-8333-333333333333','role','authenticated')::text,true);
  select * into result from public.request_trip_share_invite(current_setting('roam.qa.expired_open_token'),'Expired');
  if result.status<>'unavailable' then raise exception 'FAIL expired open claim';end if;
  select * into result from public.get_trip_share_invite_status(current_setting('roam.qa.expired_pending_token'));
  if result.status<>'unavailable' then raise exception 'FAIL expired pending status';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub','8a000001-1111-4111-8111-111111111111','role','authenticated')::text,true);
  begin perform public.decide_trip_share_invite(trip,current_setting('roam.qa.expired_pending_id')::uuid,true);raise exception 'FAIL expired pending approval';exception when insufficient_privilege then null;end;
  begin perform public.decide_trip_share_invite(trip,current_setting('roam.qa.changed_id')::uuid,true);raise exception 'FAIL changed email approval';exception when insufficient_privilege then null;end;
  if not exists(select 1 from public.list_trip_share_invites(trip) i where i.id=current_setting('roam.qa.expired_open_id')::uuid and i.status='expired') then raise exception 'FAIL owner expired status';end if;
end $qa$;
reset role;
select 'PASS: share invites prevent anonymous/unverified claims, outsider access, takeover, cross-trip/co-organizer approval, replay, revoked/expired approval, and changed-email approval' as result;
rollback;
