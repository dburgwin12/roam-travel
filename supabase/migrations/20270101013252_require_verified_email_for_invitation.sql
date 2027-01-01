create schema if not exists roam_private;
revoke all on schema roam_private from public,anon;
grant usage on schema roam_private to authenticated;
create function roam_private.has_confirmed_email() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null)
$$;
revoke all on function roam_private.has_confirmed_email() from public,anon;
grant execute on function roam_private.has_confirmed_email() to authenticated;
drop policy "Invited users join as members" on public.trip_members;
create policy "Invited users join as members" on public.trip_members for insert to authenticated
with check (
 user_id=(select auth.uid()) and role='member'
 and (select roam_private.has_confirmed_email())
 and exists(select 1 from public.trip_invitations i where i.trip_id=trip_members.trip_id
 and i.email=lower((select auth.jwt()->>'email'))
 and i.revoked_at is null and i.expires_at > now())
);
