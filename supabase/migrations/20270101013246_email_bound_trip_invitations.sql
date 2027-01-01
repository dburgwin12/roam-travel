create table public.trip_invitations (
 id uuid primary key default gen_random_uuid(),
 trip_id uuid not null references public.trips(id) on delete cascade,
 email text not null,
 invited_by uuid not null references public.profiles(id),
 expires_at timestamptz not null default (now() + interval '14 days'),
 revoked_at timestamptz,
 created_at timestamptz not null default now(),
 constraint valid_invite_email check (email = lower(trim(email)) and length(email) between 3 and 254)
);
create index trip_invitations_trip_idx on public.trip_invitations(trip_id);
create unique index trip_invitations_active_email_idx on public.trip_invitations(trip_id,email) where revoked_at is null;
alter table public.trip_invitations enable row level security;
grant select,insert,update,delete on public.trip_invitations to authenticated;
create policy "Owners view invitations" on public.trip_invitations for select to authenticated
using (exists(select 1 from public.trips t where t.id=trip_id and t.owner_id=(select auth.uid())));
create policy "Owners create invitations" on public.trip_invitations for insert to authenticated
with check (invited_by=(select auth.uid()) and revoked_at is null and expires_at > now()
and exists(select 1 from public.trips t where t.id=trip_id and t.owner_id=(select auth.uid())));
create policy "Owners revoke invitations" on public.trip_invitations for update to authenticated
using (exists(select 1 from public.trips t where t.id=trip_id and t.owner_id=(select auth.uid())))
with check (exists(select 1 from public.trips t where t.id=trip_id and t.owner_id=(select auth.uid())));
create or replace function public.lock_invitation_identity() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.trip_id is distinct from old.trip_id or new.email is distinct from old.email or new.invited_by is distinct from old.invited_by or new.expires_at is distinct from old.expires_at or new.created_at is distinct from old.created_at then
 raise exception 'Only invitation revocation may be changed';
 end if;
 if old.revoked_at is not null and new.revoked_at is null then
 raise exception 'Revoked invitations cannot be reactivated';
 end if;
 return new;
end $$;
revoke all on function public.lock_invitation_identity() from public,anon,authenticated;
create trigger invitation_identity_guard before update on public.trip_invitations
for each row execute function public.lock_invitation_identity();

-- A signed-in user may join only if their verified account email has a live invitation.
create policy "Invited users join as members" on public.trip_members for insert to authenticated
with check (
 user_id=(select auth.uid()) and role='member'
 and coalesce((select auth.jwt()->>'email_verified'),'false') <> 'false'
 and exists(select 1 from public.trip_invitations i where i.trip_id=trip_members.trip_id
 and i.email=lower((select auth.jwt()->>'email'))
 and i.revoked_at is null and i.expires_at > now())
);
-- Only owners may create trips. Invited members cannot change the official trip.
