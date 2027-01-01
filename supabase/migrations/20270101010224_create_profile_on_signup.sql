create or replace function public.create_roam_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
 return new;
end $$;
revoke all on function public.create_roam_profile() from public, anon, authenticated;
create trigger create_roam_profile_after_signup after insert on auth.users for each row execute function public.create_roam_profile();
