create policy "Verified invitees view their invitations" on public.trip_invitations for select to authenticated
using ((select roam_private.has_confirmed_email()) and email=lower((select auth.jwt()->>'email')) and revoked_at is null and expires_at>now());
