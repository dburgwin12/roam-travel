begin;
-- Synthetic fixture identities and trips only. Entire regression rolls back.
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data)
values
('71111111-1111-4111-8111-111111111111','roam-chat-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('72222222-2222-4222-8222-222222222222','roam-chat-co@example.invalid',now(),'authenticated','authenticated','{}'),
('73333333-3333-4333-8333-333333333333','roam-chat-member@example.invalid',now(),'authenticated','authenticated','{}'),
('74444444-4444-4444-8444-444444444444','roam-chat-outsider@example.invalid',now(),'authenticated','authenticated','{}');
set local role authenticated;
do $qa$
declare
 owner_id constant uuid:='71111111-1111-4111-8111-111111111111';
 co_id constant uuid:='72222222-2222-4222-8222-222222222222';
 member_id constant uuid:='73333333-3333-4333-8333-333333333333';
 outsider_id constant uuid:='74444444-4444-4444-8444-444444444444';
 trip constant uuid:='a7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 another constant uuid:='b7bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 first_message public.trip_chat_messages%rowtype;
 organizer_message public.trip_chat_messages%rowtype;
 member_message public.trip_chat_messages%rowtype;
 co_message public.trip_chat_messages%rowtype;
 cursor_sequence bigint;
 unread_count integer;
 nonce uuid;
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 insert into public.trips(id,owner_id,title) values(trip,owner_id,'QA private chat'),(another,owner_id,'QA separate private chat');
 insert into public.trip_members(trip_id,user_id,role) values(trip,member_id,'member'),(trip,co_id,'member');
 update public.trip_members set role='co_organizer' where trip_id=trip and user_id=co_id;
 update public.profiles set display_name='QA owner' where id=owner_id;

 insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body)
 values(trip,owner_id,gen_random_uuid(),'message','First message') returning * into first_message;
 if first_message.sequence <> 1 or first_message.sender_role <> 'owner' or first_message.sender_name <> 'QA owner' then
   raise exception 'FAIL metadata assigned by server';
 end if;
 insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body)
 values(trip,owner_id,gen_random_uuid(),'announcement','Organizer update') returning * into organizer_message;
 if organizer_message.sequence <> 2 then raise exception 'FAIL owner announcement ordering'; end if;
 insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body)
 values(another,owner_id,gen_random_uuid(),'announcement','Other trip message');
 if not exists(select 1 from public.trip_chat_messages where trip_id=another and sequence=1) then raise exception 'FAIL separate trip sequence';end if;

 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated')::text,true);
 if exists(select 1 from public.trip_chat_messages where trip_id in(trip,another)) then raise exception 'FAIL outsider read';end if;
 begin
   insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body) values(trip,outsider_id,gen_random_uuid(),'message','Outsider');
   raise exception 'FAIL outsider post';
 exception when insufficient_privilege then null; end;
 begin
   insert into public.trip_chat_read_cursors(trip_id,user_id,last_read_sequence) values(trip,outsider_id,1);
   raise exception 'FAIL outsider cursor';
 exception when insufficient_privilege then null; end;

 perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
 if (select count(*) from public.trip_chat_messages where trip_id=trip) <> 2 then raise exception 'FAIL member read';end if;
 if exists(select 1 from public.trip_chat_messages where trip_id=another) then raise exception 'FAIL cross-trip read';end if;
 begin
   insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body) values(trip,member_id,gen_random_uuid(),'announcement','Member announcement');
   raise exception 'FAIL member announcement';
 exception when insufficient_privilege then null; end;
 begin
   insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body) values(trip,owner_id,gen_random_uuid(),'message','Forged author');
   raise exception 'FAIL forged author';
 exception when insufficient_privilege then null; end;
 begin
   insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body,sender_role,sequence,sender_name)
     values(trip,member_id,gen_random_uuid(),'message','Forged metadata','owner',999,'Fake');
   raise exception 'FAIL forged server metadata';
 exception when insufficient_privilege then null; end;
 begin
   insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body) values(trip,member_id,gen_random_uuid(),'message','  ');
   raise exception 'FAIL empty body';
 exception when invalid_parameter_value or check_violation then null; end;
 nonce:=gen_random_uuid();
 insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body) values(trip,member_id,nonce,'message','Member message') returning * into member_message;
 if member_message.sequence <> 3 or member_message.sender_role <> 'member' then raise exception 'FAIL failed write advanced sequence';end if;
 begin
   insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body) values(trip,member_id,nonce,'message','Member message');
   raise exception 'FAIL duplicate nonce accepted';
 exception when unique_violation then null; end;
 begin
   update public.trip_chat_messages set kind='announcement' where id=member_message.id;
   raise exception 'FAIL message kind updated';
 exception when insufficient_privilege then null; end;
 begin
   delete from public.trip_chat_messages where id=first_message.id;
   raise exception 'FAIL message delete';
 exception when insufficient_privilege then null;end;

 insert into public.trip_chat_read_cursors(trip_id,user_id,last_read_sequence) values(trip,member_id,organizer_message.sequence);
 begin
   insert into public.trip_chat_read_cursors(trip_id,user_id,last_read_sequence) values(trip,owner_id,1);
   raise exception 'FAIL impersonated cursor';
 exception when insufficient_privilege then null;end;
 begin
   update public.trip_chat_read_cursors set last_read_sequence=999 where trip_id=trip and user_id=member_id;
   raise exception 'FAIL invalid cursor advanced';
 exception when insufficient_privilege then null;end;
 update public.trip_chat_read_cursors set last_read_sequence=first_message.sequence where trip_id=trip and user_id=member_id;
 select last_read_sequence into cursor_sequence from public.trip_chat_read_cursors where trip_id=trip and user_id=member_id;
 if cursor_sequence <> organizer_message.sequence then raise exception 'FAIL stale cursor regressed';end if;

 perform set_config('request.jwt.claims',jsonb_build_object('sub',co_id,'role','authenticated')::text,true);
 insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body) values(trip,co_id,gen_random_uuid(),'announcement','Co-organizer update') returning * into co_message;
 if co_message.sequence<>4 or co_message.sender_role<>'co_organizer' then raise exception 'FAIL co-organizer announcement';end if;
 if exists(select 1 from public.trip_chat_read_cursors where trip_id=trip and user_id=member_id) then raise exception 'FAIL another traveler cursor read';end if;

 perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
 select count(*) into unread_count from public.trip_chat_messages where trip_id=trip and sequence>cursor_sequence and sender_id<>member_id;
 if unread_count<>1 then raise exception 'FAIL unread count: %',unread_count;end if;
 insert into public.trip_chat_read_cursors(trip_id,user_id,last_read_sequence) values(trip,member_id,co_message.sequence)
 on conflict (trip_id,user_id) do update set last_read_sequence=excluded.last_read_sequence;
 if (select last_read_sequence from public.trip_chat_read_cursors where trip_id=trip and user_id=member_id)<>co_message.sequence then raise exception 'FAIL cursor upsert';end if;

 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 if exists(select 1 from public.trip_chat_read_cursors where trip_id=trip and user_id=member_id) then raise exception 'FAIL owner reads member cursor';end if;
 update public.trip_members set role='member' where trip_id=trip and user_id=co_id;
 delete from public.trip_members where trip_id=trip and user_id=member_id;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',co_id,'role','authenticated')::text,true);
 begin
   insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body) values(trip,co_id,gen_random_uuid(),'announcement','Former organizer');
   raise exception 'FAIL demoted organizer can announce';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
 if exists(select 1 from public.trip_chat_messages where trip_id=trip) or exists(select 1 from public.trip_chat_read_cursors where trip_id=trip) then raise exception 'FAIL removed member read';end if;
 begin
   insert into public.trip_chat_messages(trip_id,sender_id,client_nonce,kind,body) values(trip,member_id,gen_random_uuid(),'message','Former member');
   raise exception 'FAIL removed member post';
 exception when insufficient_privilege then null;end;
end $qa$;
reset role;
set local role anon;
do $qa$
begin
 begin
   perform 1 from public.trip_chat_messages limit 1;
   raise exception 'FAIL anonymous chat SELECT grant';
 exception when insufficient_privilege then null;end;
 begin
   perform 1 from public.trip_chat_read_cursors limit 1;
   raise exception 'FAIL anonymous cursor SELECT grant';
 exception when insufficient_privilege then null;end;
end $qa$;
reset role;
select 'PASS: private chat; sender and organizer RLS; isolation and revocation; immutable server metadata; ordered messages; nonce dedup; private monotonic unread cursors' as result;
rollback;
