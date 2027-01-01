-- Removing a member must also revoke their existing invitation, otherwise
-- a previously authorized account can immediately rejoin with the old link.
create or replace function roam_private.revoke_removed_member_invitation()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  -- A deleted trip cascades both memberships and invitations already.
  -- A normal removal must be initiated by the current trip owner.
  if not roam_private.is_trip_owner(old.trip_id) then
    return old;
  end if;
  update public.trip_invitations
     set revoked_at = now()
   where trip_id = old.trip_id
     and revoked_at is null
     and email = (
       select lower(trim(u.email))
       from auth.users u where u.id = old.user_id
     );
  return old;
end;
$$;
revoke all on function roam_private.revoke_removed_member_invitation() from public, anon, authenticated;
create trigger revoke_removed_member_invitation
after delete on public.trip_members
for each row execute function roam_private.revoke_removed_member_invitation();

create or replace function roam_private.prevent_member_reassignment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.trip_id is distinct from old.trip_id or new.user_id is distinct from old.user_id then
    raise exception 'Membership identity cannot be changed';
  end if;
  return new;
end;
$$;
revoke all on function roam_private.prevent_member_reassignment() from public, anon, authenticated;
create trigger membership_identity_guard
before update on public.trip_members
for each row execute function roam_private.prevent_member_reassignment();
