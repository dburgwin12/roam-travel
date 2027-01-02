-- Rich activity and accommodation details, without changing existing group boundaries.
alter table public.itinerary_items
  add column source_url text check (source_url is null or (length(source_url) <= 2048 and source_url ~ '^https://[^[:space:]]+$')),
  add column location text check (location is null or length(location) <= 300),
  add column price_amount numeric(12,2) check (price_amount is null or price_amount >= 0),
  add column price_currency text not null default 'USD' check (price_currency ~ '^[A-Z]{3}$'),
  add column duration text check (duration is null or length(duration) <= 120),
  add column image_path text check (image_path is null or (split_part(image_path,'/',1) = trip_id::text and length(image_path) <= 240));
alter table public.trip_accommodations
  add column total_price numeric(12,2) check (total_price is null or total_price >= 0),
  add column price_currency text not null default 'USD' check (price_currency ~ '^[A-Z]{3}$'),
  add column bedrooms integer check (bedrooms is null or bedrooms between 0 and 100),
  add column bathrooms numeric(4,1) check (bathrooms is null or bathrooms between 0 and 100),
  add column image_path text check (image_path is null or (split_part(image_path,'/',1) = trip_id::text and length(image_path) <= 240));

-- A creator can edit their pending suggestion, but never change its review status.
create policy "Creators edit pending itinerary details" on public.itinerary_items for update to authenticated
using (created_by = (select auth.uid()) and status = 'suggested' and exists
 (select 1 from public.trips t where t.id = itinerary_items.trip_id))
with check (created_by = (select auth.uid()) and status = 'suggested' and reviewed_by is null and reviewed_at is null and exists
 (select 1 from public.trips t where t.id = itinerary_items.trip_id));
create policy "Creators edit pending accommodation details" on public.trip_accommodations for update to authenticated
using (added_by = (select auth.uid()) and status = 'suggested' and exists
 (select 1 from public.trips t where t.id = trip_accommodations.trip_id))
with check (added_by = (select auth.uid()) and status = 'suggested' and exists
 (select 1 from public.trips t where t.id = trip_accommodations.trip_id));

-- Private images are retrieved with the current traveler's authenticated session.
-- No public bucket, no long-lived shareable signed URL, and no SVG/HTML uploads.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('roam-trip-photos','roam-trip-photos',false,3145728,array['image/jpeg','image/png','image/webp']);
create policy "Roam travelers read trip photos" on storage.objects for select to authenticated
using (bucket_id = 'roam-trip-photos' and exists
 (select 1 from public.trips t where t.id::text = (storage.foldername(name))[1]));
create policy "Roam travelers upload own trip photos" on storage.objects for insert to authenticated
with check (bucket_id = 'roam-trip-photos' and (storage.foldername(name))[2] = (select auth.uid())::text
 and (array_length(storage.foldername(name),1) = 2)
 and exists (select 1 from public.trips t where t.id::text = (storage.foldername(name))[1]));
create policy "Roam travelers delete own trip photos" on storage.objects for delete to authenticated
using (bucket_id = 'roam-trip-photos' and (storage.foldername(name))[2] = (select auth.uid())::text
 and exists (select 1 from public.trips t where t.id::text = (storage.foldername(name))[1]));
