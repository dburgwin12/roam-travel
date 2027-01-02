begin;
-- Only synthetic test records; rollback regardless of success.
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('a9111111-1111-4111-8111-111111111111','roam-name-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('a9222222-2222-4222-8222-222222222222','roam-name-guest@example.invalid',now(),'authenticated','authenticated','{}'),
('a9333333-3333-4333-8333-333333333333','roam-name-outsider@example.invalid',now(),'authenticated','authenticated','{}');
set local role authenticated;
do $qa$
declare
 owner_id constant uuid:='a9111111-1111-4111-8111-111111111111';
 guest_id constant uuid:='a9222222-2222-4222-8222-222222222222';
 outsider_id constant uuid:='a9333333-3333-4333-8333-333333333333';
 trip_id_value constant uuid:='a9999999-9999-4999-8999-999999999999';
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 if not exists(select 1 from public.profiles p where p.id=owner_id and p.display_name='') then raise exception 'FAIL default name must be blank';end if;
 insert into public.profiles(id,display_name) values(owner_id,'QA Organizer') on conflict(id) do update set display_name=excluded.display_name;
 insert into public.trips(id,owner_id,title,destination) values(trip_id_value,owner_id,'QA profile trip','Japan');
 insert into public.trip_members(trip_id,user_id,role) values(trip_id_value,guest_id,'member');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',guest_id,'role','authenticated')::text,true);
 insert into public.profiles(id,display_name) values(guest_id,'QA Traveler') on conflict(id) do update set display_name=excluded.display_name;
 if not exists(select 1 from public.profiles p where p.id=guest_id and p.display_name='QA Traveler') then raise exception 'FAIL self profile save';end if;
 update public.profiles p set display_name='Unauthorized' where p.id=owner_id;
 if found then raise exception 'FAIL other profile update';end if;
 if exists(select 1 from public.profiles p where p.id=owner_id) then raise exception 'FAIL other private profile read';end if;
 if not exists(select 1 from public.roam_money_roster(trip_id_value) r where r.user_id=guest_id and r.display_name='QA Traveler') then raise exception 'FAIL trip roster changed label';end if;
 if not exists(select 1 from jsonb_array_elements(public.roam_flight_board_snapshot(trip_id_value)->'people') r where r->>'user_id'=guest_id::text and r->>'display_name'='QA Traveler') then raise exception 'FAIL flight board name';end if;
 insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body) values(trip_id_value,guest_id,'a9444444-4444-4444-8444-444444444444','message','Synthetic display-name check');
 if not exists(select 1 from public.trip_chat_messages m where m.trip_id=trip_id_value and m.sender_id=guest_id and m.sender_name='QA Traveler') then raise exception 'FAIL chat name';end if;
 update public.profiles p set display_name='QA Changed' where p.id=guest_id;
 if not exists(select 1 from public.roam_money_roster(trip_id_value) r where r.user_id=guest_id and r.display_name='QA Changed') then raise exception 'FAIL updated roster label';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated')::text,true);
 if exists(select 1 from public.roam_money_roster(trip_id_value)) then raise exception 'FAIL outsider roster access';end if;
 if public.roam_flight_board_snapshot(trip_id_value) is not null then raise exception 'FAIL outsider flight roster';end if;
 update public.profiles p set display_name='Unauthorized' where p.id=guest_id;
 if found then raise exception 'FAIL outsider profile edit';end if;
end $qa$;
rollback;
