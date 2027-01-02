-- Device subscriptions are private to their owner. Shared trip data never
-- includes push URLs or cryptographic keys.
create table public.trip_push_subscriptions (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  endpoint text not null check (length(endpoint) between 20 and 2048 and endpoint like 'https://%'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth_key text not null check (auth_key ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  primary key(trip_id,user_id,endpoint)
);
alter table public.trip_push_subscriptions enable row level security;
revoke all on public.trip_push_subscriptions from anon, authenticated;
grant select,insert,delete on public.trip_push_subscriptions to authenticated;
create policy "Travelers read own push subscriptions" on public.trip_push_subscriptions
  for select to authenticated using (user_id=(select auth.uid()));
create policy "Travelers opt in for their trip" on public.trip_push_subscriptions
  for insert to authenticated with check (
    user_id=(select auth.uid()) and exists (select 1 from public.trips t where t.id=trip_id)
  );
create policy "Travelers revoke own push subscriptions" on public.trip_push_subscriptions
  for delete to authenticated using (user_id=(select auth.uid()));

-- Private, server-only dispatch secret hash. No secret stored in source.
create table roam_private.push_dispatch_config (
  singleton boolean primary key default true check (singleton),
  dispatch_hash bytea not null check (octet_length(dispatch_hash)=32)
);
create table roam_private.push_dispatch_claims (
  message_id uuid primary key references public.trip_chat_messages(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index push_dispatch_claims_trip_time_idx on roam_private.push_dispatch_claims(trip_id,created_at);
alter table roam_private.push_dispatch_config enable row level security;
alter table roam_private.push_dispatch_claims enable row level security;
revoke all on roam_private.push_dispatch_config,roam_private.push_dispatch_claims from public,anon,authenticated;

-- Only the authenticated organizer who just posted the announcement and
-- knows the independent server secret can claim the opt-in destinations.
-- A claim can be used once, even across simultaneous requests. Return at most
-- five devices per current traveler and a bounded number of recipients.
create function roam_private.claim_announcement_push(p_trip uuid,p_message uuid,p_dispatch_key text)
returns table(endpoint text,p256dh text,auth_key text)
language plpgsql security definer set search_path='' as $$
declare
  author uuid := auth.uid();
  n integer;
begin
  if author is null or p_dispatch_key is null or length(p_dispatch_key)<>64 or not exists (
    select 1 from roam_private.push_dispatch_config c where c.dispatch_hash=pg_catalog.sha256(pg_catalog.convert_to(p_dispatch_key,'UTF8'))
  ) then raise exception 'Push dispatch not authorized' using errcode='42501'; end if;
  if not exists (
    select 1 from public.trip_chat_messages m join public.trips t on t.id=m.trip_id
    where m.id=p_message and m.trip_id=p_trip and m.sender_id=author
      and m.kind='announcement' and m.created_at>now()-interval '5 minutes'
      and (t.owner_id=author or exists (
        select 1 from public.trip_members r where r.trip_id=p_trip and r.user_id=author and r.role='co_organizer'))
  ) then raise exception 'Announcement dispatch not authorized' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_trip::text,0));
  if (select count(*) from roam_private.push_dispatch_claims c where c.trip_id=p_trip and c.created_at>now()-interval '1 hour')>=15 then
    return;
  end if;
  insert into roam_private.push_dispatch_claims(message_id,trip_id) values(p_message,p_trip) on conflict do nothing;
  get diagnostics n=row_count;
  if n<>1 then return; end if;
  return query
    select x.endpoint,x.p256dh,x.auth_key
    from (
      select s.endpoint,s.p256dh,s.auth_key,row_number() over(partition by s.user_id order by s.created_at desc,s.endpoint) as device_rank
      from public.trip_push_subscriptions s
      join public.trips t on t.id=s.trip_id
      where s.trip_id=p_trip and s.user_id<>author and (
        t.owner_id=s.user_id or exists (select 1 from public.trip_members r where r.trip_id=p_trip and r.user_id=s.user_id)
      )
    ) x
    where x.device_rank<=5
    limit 100;
end; $$;
revoke all on function roam_private.claim_announcement_push(uuid,uuid,text) from public,anon,authenticated;
grant execute on function roam_private.claim_announcement_push(uuid,uuid,text) to authenticated;
create function public.claim_roam_announcement_push(p_trip uuid,p_message uuid,p_dispatch_key text)
returns table(endpoint text,p256dh text,auth_key text)
language sql security invoker set search_path='' as $$
  select * from roam_private.claim_announcement_push(p_trip,p_message,p_dispatch_key);
$$;
revoke all on function public.claim_roam_announcement_push(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_roam_announcement_push(uuid,uuid,text) to authenticated;
-- Prevent arbitrary device-table growth by a current member.
create function roam_private.limit_trip_push_devices()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.trip_id::text||new.user_id::text,1));
  if (select count(*) from public.trip_push_subscriptions s where s.trip_id=new.trip_id and s.user_id=new.user_id)>=5 then
    raise exception 'Maximum five devices per trip; disable an old device first' using errcode='23514';
  end if;
  return new;
end; $$;
revoke all on function roam_private.limit_trip_push_devices() from public,anon,authenticated;
grant execute on function roam_private.limit_trip_push_devices() to authenticated;
create trigger limit_trip_push_devices before insert on public.trip_push_subscriptions for each row execute function roam_private.limit_trip_push_devices();
