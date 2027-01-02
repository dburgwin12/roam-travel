-- Owner-only two-phase deletion. Storage bytes are removed exclusively via the
-- authenticated Storage API; querying metadata is only for exact-path inventory
-- and final verification. An interrupted cleanup can be retried.
create table roam_private.trip_deletions (
  trip_id uuid primary key references public.trips(id) on delete cascade,
  requested_at timestamptz not null default now()
);
alter table roam_private.trip_deletions enable row level security;
revoke all on roam_private.trip_deletions from public,anon,authenticated;

-- Acquire the trip row lock before checking whether deletion began. Normal
-- authenticated upload metadata writes serialize with the deletion request.
create function roam_private.trip_photo_upload_allowed(p_folder text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare locked_trip uuid;
begin
  if auth.uid() is null or p_folder is null or p_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false;end if;
  select t.id into locked_trip from public.trips t where t.id=p_folder::uuid
    and (t.owner_id=auth.uid() or exists(select 1 from public.trip_members m where m.trip_id=t.id and m.user_id=auth.uid()))
    for key share;
  return locked_trip is not null and not exists(select 1 from roam_private.trip_deletions d where d.trip_id=locked_trip);
end $$;
revoke all on function roam_private.trip_photo_upload_allowed(text) from public,anon,authenticated;
grant execute on function roam_private.trip_photo_upload_allowed(text) to authenticated;
create policy "Deleting Roam trips reject new uploads" on storage.objects as restrictive for insert to authenticated
with check(bucket_id<>'roam-trip-photos' or roam_private.trip_photo_upload_allowed((storage.foldername(name))[1]));

-- No signed upload URLs are used by Roam. Where the provider supports the
-- Storage operation helper, disallow issuing reusable signed upload URLs.
do $$
begin
  if pg_catalog.to_regprocedure('storage.allow_only_operation(text)') is not null then
    execute $policy$create policy "Roam uses direct authenticated uploads" on storage.objects as restrictive for insert to authenticated
      with check(bucket_id<>'roam-trip-photos' or not storage.allow_only_operation('storage.object.sign_upload_url'))$policy$;
  end if;
end $$;

create function roam_private.can_cleanup_trip_photos(p_folder text)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(
    select 1 from public.trips t join roam_private.trip_deletions d on d.trip_id=t.id
    where t.id::text=p_folder and t.owner_id=auth.uid());
$$;
revoke all on function roam_private.can_cleanup_trip_photos(text) from public,anon,authenticated;
grant execute on function roam_private.can_cleanup_trip_photos(text) to authenticated;
create policy "Deleting trip owner removes scoped trip photos" on storage.objects for delete to authenticated
using(bucket_id='roam-trip-photos' and roam_private.can_cleanup_trip_photos((storage.foldername(name))[1]));

-- Remove the ordinary authenticated direct trip-delete grant. All app deletes
-- now require the explicit confirmed RPC; FK cascades still work normally.
revoke delete on public.trips from public,anon,authenticated;

create function roam_private.confirm_trip_deletion(p_trip_id uuid,p_title text)
returns void language plpgsql volatile security definer set search_path='' as $$
declare expected text;
begin
  if auth.uid() is null then raise exception 'Trip owner required' using errcode='42501';end if;
  select t.title into expected from public.trips t where t.id=p_trip_id and t.owner_id=auth.uid() for update;
  if not found then raise exception 'Trip owner required' using errcode='42501';end if;
  if p_title is distinct from expected then raise exception 'Trip name confirmation does not match' using errcode='22023';end if;
end $$;
revoke all on function roam_private.confirm_trip_deletion(uuid,text) from public,anon,authenticated;

create function roam_private.begin_trip_deletion(p_trip_id uuid,p_title text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
  perform roam_private.confirm_trip_deletion(p_trip_id,p_title);
  insert into roam_private.trip_deletions(trip_id)values(p_trip_id)on conflict(trip_id)do nothing;
  -- A bounded page, deliberately no offset: remove these first and fetch the
  -- next page. The exact UUID followed by slash excludes every other trip.
  return coalesce((select pg_catalog.jsonb_agg(names.name order by names.name) from
    (select o.name from storage.objects o where o.bucket_id='roam-trip-photos'
      and o.name like p_trip_id::text||'/%' order by o.name limit 100) names),'[]'::jsonb);
end $$;
revoke all on function roam_private.begin_trip_deletion(uuid,text) from public,anon,authenticated;
grant execute on function roam_private.begin_trip_deletion(uuid,text) to authenticated;

create function public.roam_begin_trip_deletion(p_trip_id uuid,p_title text)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select roam_private.begin_trip_deletion(p_trip_id,p_title);
$$;
revoke all on function public.roam_begin_trip_deletion(uuid,text) from public,anon,authenticated;
grant execute on function public.roam_begin_trip_deletion(uuid,text) to authenticated;

create function roam_private.finish_trip_deletion(p_trip_id uuid,p_title text)
returns uuid language plpgsql volatile security definer set search_path='' as $$
begin
  perform roam_private.confirm_trip_deletion(p_trip_id,p_title);
  if not exists(select 1 from roam_private.trip_deletions d where d.trip_id=p_trip_id) then
    raise exception 'Trip deletion must be requested first' using errcode='22023';
  end if;
  if exists(select 1 from storage.objects o where o.bucket_id='roam-trip-photos' and o.name like p_trip_id::text||'/%') then
    raise exception 'Trip photos still need to be removed' using errcode='55000';
  end if;
  delete from public.trips t where t.id=p_trip_id and t.owner_id=auth.uid();
  if not found then raise exception 'Trip owner required' using errcode='42501';end if;
  return p_trip_id;
end $$;
revoke all on function roam_private.finish_trip_deletion(uuid,text) from public,anon,authenticated;
grant execute on function roam_private.finish_trip_deletion(uuid,text) to authenticated;
create function public.roam_finish_trip_deletion(p_trip_id uuid,p_title text)
returns uuid language sql volatile security invoker set search_path='' as $$
  select roam_private.finish_trip_deletion(p_trip_id,p_title);
$$;
revoke all on function public.roam_finish_trip_deletion(uuid,text) from public,anon,authenticated;
grant execute on function public.roam_finish_trip_deletion(uuid,text) to authenticated;

create function roam_private.trip_deletion_pending(p_trip_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(
    select 1 from public.trips t join roam_private.trip_deletions d on d.trip_id=t.id
    where t.id=p_trip_id and t.owner_id=auth.uid());
$$;
revoke all on function roam_private.trip_deletion_pending(uuid) from public,anon,authenticated;
grant execute on function roam_private.trip_deletion_pending(uuid) to authenticated;
create function public.roam_trip_deletion_pending(p_trip_id uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select roam_private.trip_deletion_pending(p_trip_id);
$$;
revoke all on function public.roam_trip_deletion_pending(uuid) from public,anon,authenticated;
grant execute on function public.roam_trip_deletion_pending(uuid) to authenticated;
