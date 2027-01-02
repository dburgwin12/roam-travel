-- One-time owner-issued share links. This table is intentionally outside the
-- exposed schema; opaque token hashes and requester identities are not directly
-- readable by any browser role. Existing email-bound invitations are unchanged.
create table roam_private.trip_share_invites (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  token_hash bytea not null unique check (octet_length(token_hash)=32),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  state text not null default 'open' check (state in ('open','pending','approved','denied','revoked')),
  requester_id uuid references public.profiles(id) on delete cascade,
  requester_name text check (requester_name is null or (char_length(requester_name) between 1 and 80 and requester_name !~ '[[:cntrl:]]')),
  requester_email text check (requester_email is null or (char_length(requester_email) between 3 and 254 and requester_email=lower(btrim(requester_email)))),
  requested_at timestamptz,
  decided_at timestamptz,
  constraint share_invite_expiration check (expires_at>created_at),
  constraint share_invite_request_identity check (
    (requester_id is null and requester_name is null and requester_email is null and requested_at is null)
    or (requester_id is not null and requester_name is not null and requester_email is not null and requested_at is not null)
  ),
  constraint share_invite_state check (
    (state='open' and requester_id is null and decided_at is null)
    or (state='pending' and requester_id is not null and decided_at is null)
    or (state in ('approved','denied') and requester_id is not null and decided_at is not null)
    or (state='revoked' and decided_at is not null)
  )
);
create index trip_share_invites_trip_created_idx on roam_private.trip_share_invites(trip_id,created_at desc);
create index trip_share_invites_requester_idx on roam_private.trip_share_invites(requester_id) where requester_id is not null;
alter table roam_private.trip_share_invites enable row level security;
revoke all on roam_private.trip_share_invites from public,anon,authenticated;

-- Only auth.users, not editable JWT metadata, establishes verified identity.
-- This helper is used internally by narrow definer functions (never an RPC).
create function roam_private.share_invite_confirmed_email()
returns text language sql stable security definer set search_path='' as $$
  select lower(btrim(u.email))
  from auth.users u join public.profiles p on p.id=u.id
  where u.id=auth.uid() and u.email_confirmed_at is not null
    and char_length(btrim(u.email)) between 3 and 254
    and u.email !~ '[[:cntrl:]]' and position('@' in u.email)>1
$$;
revoke all on function roam_private.share_invite_confirmed_email() from public,anon,authenticated;

-- Generate the opaque token using cryptographic v4 UUIDs (~244 random bits).
-- Return it only once, to the verified trip owner creating this invite.
create function roam_private.create_trip_share_invite(p_trip uuid)
returns table(id uuid,token text,expires_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  secret text;
  inserted roam_private.trip_share_invites%rowtype;
  issued timestamptz;
begin
  if actor is null then raise exception 'Share invites require sign-in' using errcode='42501'; end if;
  -- Lock the trip first to serialize creation against owner actions/deletion.
  perform 1 from public.trips t where t.id=p_trip and t.owner_id=actor for update;
  if not found then raise exception 'Only the trip owner may create share invites' using errcode='42501'; end if;
  issued:=clock_timestamp();
  if (select count(*) from roam_private.trip_share_invites i where i.trip_id=p_trip
       and i.state in ('open','pending') and i.expires_at>issued)>=25
    or (select count(*) from roam_private.trip_share_invites i where i.trip_id=p_trip
       and i.created_at>issued-interval '1 hour')>=40 then
    raise exception 'Too many active or recent share invites' using errcode='22023';
  end if;
  secret:=replace(pg_catalog.gen_random_uuid()::text,'-','')||replace(pg_catalog.gen_random_uuid()::text,'-','');
  insert into roam_private.trip_share_invites(trip_id,created_by,token_hash,created_at,expires_at)
    values(p_trip,actor,pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8')),issued,issued+interval '7 days')
    returning * into inserted;
  return query select inserted.id,secret,inserted.expires_at;
end $$;
revoke all on function roam_private.create_trip_share_invite(uuid) from public,anon,authenticated;
grant execute on function roam_private.create_trip_share_invite(uuid) to authenticated;
create function public.create_trip_share_invite(p_trip uuid)
returns table(id uuid,token text,expires_at timestamptz)
language sql security invoker set search_path='' as $$
  select * from roam_private.create_trip_share_invite(p_trip)
$$;
revoke all on function public.create_trip_share_invite(uuid) from public,anon,authenticated;
grant execute on function public.create_trip_share_invite(uuid) to authenticated;

-- Owner-only invite admin: no token or token hash, no phone number. Return
-- only the requester identity snapshot and status for this owner's own trip.
create function roam_private.list_trip_share_invites(p_trip uuid)
returns table(id uuid,status text,created_at timestamptz,expires_at timestamptz,
  requested_at timestamptz,requester_name text,requester_email text,decided_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if actor is null or not exists(select 1 from public.trips t where t.id=p_trip and t.owner_id=actor) then
    raise exception 'Only the trip owner may view share invites' using errcode='42501';
  end if;
  return query
    select i.id,
      case when i.state in ('open','pending') and i.expires_at<=now() then 'expired' else i.state end,
      i.created_at,i.expires_at,i.requested_at,i.requester_name,i.requester_email,i.decided_at
    from roam_private.trip_share_invites i where i.trip_id=p_trip
    order by (i.state in ('open','pending') and i.expires_at>now()) desc,i.created_at desc
    limit 100;
end $$;
revoke all on function roam_private.list_trip_share_invites(uuid) from public,anon,authenticated;
grant execute on function roam_private.list_trip_share_invites(uuid) to authenticated;
create function public.list_trip_share_invites(p_trip uuid)
returns table(id uuid,status text,created_at timestamptz,expires_at timestamptz,
  requested_at timestamptz,requester_name text,requester_email text,decided_at timestamptz)
language sql stable security invoker set search_path='' as $$
  select * from roam_private.list_trip_share_invites(p_trip)
$$;
revoke all on function public.list_trip_share_invites(uuid) from public,anon,authenticated;
grant execute on function public.list_trip_share_invites(uuid) to authenticated;

-- Status checks are read-only and privacy preserving. They never claim a
-- link, and before approval never return any trip identity, name, or data.
create function roam_private.get_trip_share_invite_status(p_token text)
returns table(status text,approved_trip_id uuid)
language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  inv roam_private.trip_share_invites%rowtype;
begin
  if actor is null or roam_private.share_invite_confirmed_email() is null then
    return query select 'verification_required'::text,null::uuid;return;
  end if;
  if p_token is null or char_length(p_token)<>64 or p_token !~ '^[0-9a-f]{64}$' then
    return query select 'unavailable'::text,null::uuid;return;
  end if;
  select i.* into inv from roam_private.trip_share_invites i where i.token_hash=pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8'));
  if not found or inv.expires_at<=now() or inv.state='revoked'
    or (inv.requester_id is not null and inv.requester_id<>actor) then
    return query select 'unavailable'::text,null::uuid;return;
  end if;
  if inv.state='denied' then return query select 'denied'::text,null::uuid;return;end if;
  if inv.state='pending' then return query select 'pending'::text,null::uuid;return;end if;
  if exists(select 1 from public.trips t where t.id=inv.trip_id and t.owner_id=actor)
     or exists(select 1 from public.trip_members m where m.trip_id=inv.trip_id and m.user_id=actor) then
    return query select case when inv.state='approved' then 'approved' else 'already_member' end,inv.trip_id;return;
  end if;
  if inv.state='open' then return query select 'available'::text,null::uuid;return;end if;
  -- A removed traveler cannot regain membership using an approved/consumed link.
  return query select 'unavailable'::text,null::uuid;
end $$;
revoke all on function roam_private.get_trip_share_invite_status(text) from public,anon,authenticated;
grant execute on function roam_private.get_trip_share_invite_status(text) to authenticated;
create function public.get_trip_share_invite_status(p_token text)
returns table(status text,approved_trip_id uuid)
language sql stable security invoker set search_path='' as $$
  select * from roam_private.get_trip_share_invite_status(p_token)
$$;
revoke all on function public.get_trip_share_invite_status(text) from public,anon,authenticated;
grant execute on function public.get_trip_share_invite_status(text) to authenticated;

-- First verified request claims the link under a row lock. Multiple requests
-- from the same user are idempotent, other verified accounts cannot take over.
-- The name is an explicitly supplied display name, not a security identity;
-- only the live verified email/account ID are used for authorization.
create function roam_private.request_trip_share_invite(p_token text,p_display_name text)
returns table(status text,approved_trip_id uuid)
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  verified_email text;
  clean_name text;
  inv roam_private.trip_share_invites%rowtype;
begin
  verified_email:=roam_private.share_invite_confirmed_email();
  if actor is null or verified_email is null then
    return query select 'verification_required'::text,null::uuid;return;
  end if;
  if p_token is null or char_length(p_token)<>64 or p_token !~ '^[0-9a-f]{64}$' then
    return query select 'unavailable'::text,null::uuid;return;
  end if;
  select i.* into inv from roam_private.trip_share_invites i
    where i.token_hash=pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8')) for update;
  if not found or inv.expires_at<=clock_timestamp() or inv.state='revoked'
    or (inv.requester_id is not null and inv.requester_id<>actor) then
    return query select 'unavailable'::text,null::uuid;return;
  end if;
  if inv.state='pending' then return query select 'pending'::text,null::uuid;return;end if;
  if inv.state='denied' then return query select 'denied'::text,null::uuid;return;end if;
  if exists(select 1 from public.trips t where t.id=inv.trip_id and t.owner_id=actor)
     or exists(select 1 from public.trip_members m where m.trip_id=inv.trip_id and m.user_id=actor) then
    return query select case when inv.state='approved' then 'approved' else 'already_member' end,inv.trip_id;return;
  end if;
  if inv.state<>'open' then return query select 'unavailable'::text,null::uuid;return;end if;
  -- Bounds prior to regex processing protect the RPC from large supplied names.
  if p_display_name is null or char_length(p_display_name)>160 or p_display_name ~ '[[:cntrl:]‪-‮⁦-⁩]' then
    raise exception 'Enter a display name of 1 to 80 characters' using errcode='22023';
  end if;
  clean_name:=btrim(regexp_replace(p_display_name,'[[:space:]]+',' ','g'));
  if char_length(clean_name) not between 1 and 80 then
    raise exception 'Enter a display name of 1 to 80 characters' using errcode='22023';
  end if;
  -- Recheck and lock the actual verified account after acquiring the invite
  -- lock. A concurrent identity change cannot make an unverified claim.
  select lower(btrim(u.email)) into verified_email from auth.users u
    where u.id=actor and u.email_confirmed_at is not null
      and char_length(btrim(u.email)) between 3 and 254
      and u.email !~ '[[:cntrl:]]' and position('@' in u.email)>1 for share;
  if not found or verified_email is null then
    return query select 'verification_required'::text,null::uuid;return;
  end if;
  if inv.expires_at<=clock_timestamp() then return query select 'unavailable'::text,null::uuid;return;end if;
  -- Snapshot the actual verified address; a change later requires a new invite.
  update roam_private.trip_share_invites i set state='pending',requester_id=actor,
    requester_name=clean_name,requester_email=verified_email,requested_at=clock_timestamp()
  where i.id=inv.id;
  return query select 'pending'::text,null::uuid;
end $$;
revoke all on function roam_private.request_trip_share_invite(text,text) from public,anon,authenticated;
grant execute on function roam_private.request_trip_share_invite(text,text) to authenticated;
create function public.request_trip_share_invite(p_token text,p_display_name text)
returns table(status text,approved_trip_id uuid)
language sql security invoker set search_path='' as $$
  select * from roam_private.request_trip_share_invite(p_token,p_display_name)
$$;
revoke all on function public.request_trip_share_invite(text,text) from public,anon,authenticated;
grant execute on function public.request_trip_share_invite(text,text) to authenticated;

-- Owner approval is the only path from a share request to membership. Use
-- consistent trip->invite lock order; check owner, state, expiry and live
-- verified requester identity before inserting membership in this transaction.
create function roam_private.decide_trip_share_invite(p_trip uuid,p_invite uuid,p_approve boolean)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); inv roam_private.trip_share_invites%rowtype; current_email text;
begin
  if actor is null or p_approve is null then raise exception 'Share invite decision not authorized' using errcode='42501';end if;
  perform 1 from public.trips t where t.id=p_trip and t.owner_id=actor for update;
  if not found then raise exception 'Only the trip owner may decide requests' using errcode='42501';end if;
  select i.* into inv from roam_private.trip_share_invites i where i.id=p_invite and i.trip_id=p_trip for update;
  if not found or inv.expires_at<=clock_timestamp() or inv.state='revoked' then
    raise exception 'The share invite is unavailable or expired' using errcode='42501';
  end if;
  if inv.state='approved' and p_approve then
    if exists(select 1 from public.trip_members m where m.trip_id=p_trip and m.user_id=inv.requester_id) then return 'approved';end if;
    raise exception 'This traveler no longer has access; create a new invite' using errcode='42501';
  end if;
  if inv.state='denied' and not p_approve then return 'denied';end if;
  if inv.state<>'pending' or inv.requester_id is null then
    raise exception 'There is no pending request for this invitation' using errcode='42501';
  end if;
  if p_approve then
    -- Lock the verified user row so email cannot change during approval.
    select lower(btrim(u.email)) into current_email from auth.users u
     where u.id=inv.requester_id and u.email_confirmed_at is not null for share;
    if not found or current_email is distinct from inv.requester_email then
      raise exception 'Requester email changed or is no longer verified; create a new invite' using errcode='42501';
    end if;
    if inv.expires_at<=clock_timestamp() then raise exception 'The share invite is unavailable or expired' using errcode='42501';end if;
    -- Do not elevate an existing membership on conflict.
    insert into public.trip_members(trip_id,user_id,role) values(p_trip,inv.requester_id,'member')
      on conflict (trip_id,user_id) do nothing;
  end if;
  update roam_private.trip_share_invites i set state=case when p_approve then 'approved' else 'denied' end,
    decided_at=clock_timestamp() where i.id=inv.id;
  return case when p_approve then 'approved' else 'denied' end;
end $$;
revoke all on function roam_private.decide_trip_share_invite(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function roam_private.decide_trip_share_invite(uuid,uuid,boolean) to authenticated;
create function public.decide_trip_share_invite(p_trip uuid,p_invite uuid,p_approve boolean)
returns text language sql security invoker set search_path='' as $$
  select roam_private.decide_trip_share_invite(p_trip,p_invite,p_approve)
$$;
revoke all on function public.decide_trip_share_invite(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.decide_trip_share_invite(uuid,uuid,boolean) to authenticated;

-- Revocation invalidates an unclaimed link or pending request. Approved
-- memberships can only be removed by the existing member-removal flow.
create function roam_private.revoke_trip_share_invite(p_trip uuid,p_invite uuid)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); inv roam_private.trip_share_invites%rowtype;
begin
  if actor is null then raise exception 'Share invite revocation not authorized' using errcode='42501';end if;
  perform 1 from public.trips t where t.id=p_trip and t.owner_id=actor for update;
  if not found then raise exception 'Only the trip owner may revoke share invites' using errcode='42501';end if;
  select i.* into inv from roam_private.trip_share_invites i where i.trip_id=p_trip and i.id=p_invite for update;
  if not found then raise exception 'Share invite unavailable' using errcode='42501';end if;
  if inv.state in ('open','pending') then
    update roam_private.trip_share_invites i set state='revoked',decided_at=clock_timestamp() where i.id=inv.id;
    return 'revoked';
  end if;
  return inv.state;
end $$;
revoke all on function roam_private.revoke_trip_share_invite(uuid,uuid) from public,anon,authenticated;
grant execute on function roam_private.revoke_trip_share_invite(uuid,uuid) to authenticated;
create function public.revoke_trip_share_invite(p_trip uuid,p_invite uuid)
returns text language sql security invoker set search_path='' as $$
  select roam_private.revoke_trip_share_invite(p_trip,p_invite)
$$;
revoke all on function public.revoke_trip_share_invite(uuid,uuid) from public,anon,authenticated;
grant execute on function public.revoke_trip_share_invite(uuid,uuid) to authenticated;

