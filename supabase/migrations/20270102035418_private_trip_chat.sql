-- Private group chat, organizer announcements, and per-traveler unread cursors.
-- Deliberately no public channels, public message access, phone numbers, or SMS.
create table roam_private.trip_chat_counters (
  trip_id uuid primary key references public.trips(id) on delete cascade,
  last_sequence bigint not null check (last_sequence > 0)
);
alter table roam_private.trip_chat_counters enable row level security;
revoke all on roam_private.trip_chat_counters from public, anon, authenticated;

create table public.trip_chat_messages (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  client_nonce uuid not null,
  sequence bigint not null check (sequence > 0),
  kind text not null default 'message' check (kind in ('message','announcement')),
  body text not null check (char_length(body) between 1 and 2000 and body ~ '[^[:space:]]'),
  sender_name text not null check (char_length(sender_name) between 1 and 80),
  sender_role text not null check (sender_role in ('owner','co_organizer','member')),
  created_at timestamptz not null default clock_timestamp(),
  unique(trip_id, sequence),
  unique(trip_id, sender_id, client_nonce)
);
create index trip_chat_announcements_idx on public.trip_chat_messages(trip_id,sequence desc) where kind = 'announcement';
create index trip_chat_sender_idx on public.trip_chat_messages(sender_id);

alter table public.trip_chat_messages enable row level security;
revoke all on public.trip_chat_messages from public, anon, authenticated;
grant select on public.trip_chat_messages to authenticated;
-- Database-derived identity, ordering, role, name and time cannot be supplied
-- or edited directly, even by an organizer.
grant insert (trip_id,sender_id,client_nonce,kind,body) on public.trip_chat_messages to authenticated;

create policy "Trip travelers read chat" on public.trip_chat_messages
for select to authenticated using (
  exists(select 1 from public.trips t where t.id = trip_chat_messages.trip_id)
);
create policy "Travelers send own chat and organizers announce" on public.trip_chat_messages
for insert to authenticated with check (
  sender_id = (select auth.uid())
  and exists(select 1 from public.trips t where t.id = trip_chat_messages.trip_id)
  and (
    kind = 'message' or (
      kind = 'announcement' and (
        roam_private.is_trip_owner(trip_id)
        or exists(select 1 from public.trip_members m
          where m.trip_id = trip_chat_messages.trip_id
          and m.user_id = (select auth.uid()) and m.role = 'co_organizer')
      )
    )
  )
);

-- Per-trip, row-locked counter avoids globally leaking other trips' traffic
-- through sequence gaps. Serializes concurrent inserts with commit order so a
-- read cursor can never skip a message from an earlier pending transaction.
-- This private definer is necessary because counters must not be mutable by
-- authenticated users. It independently validates sender membership/role before
-- touching the counter, uses fully-qualified objects, and is not an exposed RPC.
create function roam_private.assign_trip_chat_metadata()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  actual_role text;
  profile_name text;
begin
  if actor is null or new.sender_id is distinct from actor then
    raise exception 'Chat sender must be the signed-in traveler' using errcode = '42501';
  end if;
  select case when t.owner_id = actor then 'owner' else m.role end
    into actual_role
  from public.trips t
  left join public.trip_members m on m.trip_id = t.id and m.user_id = actor
  where t.id = new.trip_id
    and (t.owner_id = actor or m.user_id is not null);
  if actual_role is null or actual_role not in ('owner','co_organizer','member')
    or (actual_role = 'owner' and not exists (select 1 from public.trips t where t.id = new.trip_id and t.owner_id = actor))
    or new.kind is null or new.kind not in ('message','announcement')
    or (new.kind = 'announcement' and actual_role not in ('owner','co_organizer')) then
    raise exception 'You do not have permission to post this chat item' using errcode = '42501';
  end if;
  new.body := btrim(new.body);
  if new.body is null or char_length(new.body) not between 1 and 2000 or new.body !~ '[^[:space:]]' then
    raise exception 'Messages must contain 1–2000 characters' using errcode = '22023';
  end if;
  select p.display_name into profile_name from public.profiles p where p.id = actor;
  if not found then
    raise exception 'Chat profile unavailable' using errcode = '42501';
  end if;
  -- A name is attributed from the sender's existing profile, never an email
  -- or a client-supplied identity claim. Remove control characters.
  profile_name := left(btrim(regexp_replace(coalesce(profile_name,''), '[[:cntrl:]]', '', 'g')),80);
  new.sender_name := coalesce(nullif(profile_name,''), 'Traveler ' || left(actor::text, 6));
  new.sender_role := actual_role;
  insert into roam_private.trip_chat_counters as counter (trip_id,last_sequence)
    values(new.trip_id,1)
    on conflict (trip_id) do update set last_sequence = counter.last_sequence + 1
    returning last_sequence into new.sequence;
  new.created_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function roam_private.assign_trip_chat_metadata() from public, anon, authenticated;
create trigger assign_trip_chat_metadata before insert on public.trip_chat_messages
for each row execute function roam_private.assign_trip_chat_metadata();

create table public.trip_chat_read_cursors (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_sequence bigint not null check (last_read_sequence > 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(trip_id,user_id)
);
create index trip_chat_read_cursors_user_idx on public.trip_chat_read_cursors(user_id);
alter table public.trip_chat_read_cursors enable row level security;
revoke all on public.trip_chat_read_cursors from public, anon, authenticated;
grant select on public.trip_chat_read_cursors to authenticated;
grant insert (trip_id,user_id,last_read_sequence), update (trip_id,user_id,last_read_sequence) on public.trip_chat_read_cursors to authenticated;
create policy "Travelers read only their own chat cursor" on public.trip_chat_read_cursors
for select to authenticated using (
  user_id = (select auth.uid())
  and exists(select 1 from public.trips t where t.id = trip_chat_read_cursors.trip_id)
);
create policy "Travelers create only their own valid chat cursor" on public.trip_chat_read_cursors
for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists(select 1 from public.trips t where t.id = trip_chat_read_cursors.trip_id)
  and exists(select 1 from public.trip_chat_messages m
    where m.trip_id = trip_chat_read_cursors.trip_id and m.sequence = trip_chat_read_cursors.last_read_sequence)
);
create policy "Travelers advance only their own valid chat cursor" on public.trip_chat_read_cursors
for update to authenticated using (
  user_id = (select auth.uid())
  and exists(select 1 from public.trips t where t.id = trip_chat_read_cursors.trip_id)
) with check (
  user_id = (select auth.uid())
  and exists(select 1 from public.trips t where t.id = trip_chat_read_cursors.trip_id)
  and exists(select 1 from public.trip_chat_messages m
    where m.trip_id = trip_chat_read_cursors.trip_id and m.sequence = trip_chat_read_cursors.last_read_sequence)
);
create function roam_private.guard_trip_chat_cursor()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.trip_id is distinct from old.trip_id or new.user_id is distinct from old.user_id then
    raise exception 'Chat cursor identity cannot be changed' using errcode = '42501';
  end if;
  -- Another device may already have advanced farther; stale writes cannot
  -- move the conversation back or turn read messages into unread.
  if new.last_read_sequence <= old.last_read_sequence then
    return null;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function roam_private.guard_trip_chat_cursor() from public, anon, authenticated;
create trigger guard_trip_chat_cursor before update on public.trip_chat_read_cursors
for each row execute function roam_private.guard_trip_chat_cursor();

-- Realtime Postgres Changes applies the table SELECT RLS to each recipient.
-- Keep the DB source of truth and poll when the publication isn't available.
do $$
begin
  if exists(select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    if not exists(select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_chat_messages') then
      alter publication supabase_realtime add table public.trip_chat_messages;
    end if;
    if not exists(select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_chat_read_cursors') then
      alter publication supabase_realtime add table public.trip_chat_read_cursors;
    end if;
  end if;
end;
$$;

