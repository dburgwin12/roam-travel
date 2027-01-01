revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
drop policy "Members change their votes" on public.experience_votes;
create policy "Members change their votes" on public.experience_votes for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()) and exists (select 1 from public.itinerary_items i where i.id = itinerary_item_id));
