-- Optional destination covers live in the existing private trip photo bucket.
-- Existing trips keep a neutral/default fallback; only owners update trips.
alter table public.trips
  add column cover_image_path text,
  add column cover_photo_attribution jsonb,
  add column cover_mode text not null default 'default' check (cover_mode in ('default','automatic','manual','none')),
  add column cover_destination text,
  add constraint trip_cover_path_is_owner_file check (
    cover_image_path is null or (
      length(cover_image_path) <= 150
      and split_part(cover_image_path,'/',1)=id::text
      and split_part(cover_image_path,'/',2)=owner_id::text
      and array_length(string_to_array(cover_image_path,'/'),1)=3
      and split_part(cover_image_path,'/',3) ~ '^cover-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    )
  ),
  add constraint trip_cover_mode_consistent check (
    (cover_mode in ('default','none') and cover_image_path is null and cover_photo_attribution is null and cover_destination is null)
    or (cover_mode='manual' and cover_image_path is not null and cover_photo_attribution is null and cover_destination is null)
    or (cover_mode='automatic' and cover_image_path is not null and cover_photo_attribution is not null and cover_destination is not null
      and char_length(cover_destination) between 1 and 200)
  ),
  add constraint trip_cover_attribution_verified_shape check (
    cover_photo_attribution is null or (
      jsonb_typeof(cover_photo_attribution)='object'
      and octet_length(cover_photo_attribution::text)<=2500
      and cover_photo_attribution ?& array['title','artist','license','source','licenseUrl']
      and jsonb_typeof(cover_photo_attribution->'title')='string'
      and jsonb_typeof(cover_photo_attribution->'artist')='string'
      and jsonb_typeof(cover_photo_attribution->'license')='string'
      and jsonb_typeof(cover_photo_attribution->'source')='string'
      and jsonb_typeof(cover_photo_attribution->'licenseUrl')='string'
      and char_length(cover_photo_attribution->>'title') between 1 and 300
      and char_length(cover_photo_attribution->>'artist') between 1 and 300
      and cover_photo_attribution->>'source' like 'https://commons.wikimedia.org/wiki/File:%'
      and case cover_photo_attribution->>'license'
        when 'CC BY 2.0' then cover_photo_attribution->>'licenseUrl'='https://creativecommons.org/licenses/by/2.0/'
        when 'CC BY 2.5' then cover_photo_attribution->>'licenseUrl'='https://creativecommons.org/licenses/by/2.5/'
        when 'CC BY 3.0' then cover_photo_attribution->>'licenseUrl'='https://creativecommons.org/licenses/by/3.0/'
        when 'CC BY 4.0' then cover_photo_attribution->>'licenseUrl'='https://creativecommons.org/licenses/by/4.0/'
        when 'CC BY-SA 2.0' then cover_photo_attribution->>'licenseUrl'='https://creativecommons.org/licenses/by-sa/2.0/'
        when 'CC BY-SA 2.5' then cover_photo_attribution->>'licenseUrl'='https://creativecommons.org/licenses/by-sa/2.5/'
        when 'CC BY-SA 3.0' then cover_photo_attribution->>'licenseUrl'='https://creativecommons.org/licenses/by-sa/3.0/'
        when 'CC BY-SA 4.0' then cover_photo_attribution->>'licenseUrl'='https://creativecommons.org/licenses/by-sa/4.0/'
        when 'CC0' then cover_photo_attribution->>'licenseUrl'='https://creativecommons.org/publicdomain/zero/1.0/'
        when 'Public domain' then cover_photo_attribution->>'licenseUrl'='https://commons.wikimedia.org/wiki/Help:Public_domain'
        else false
      end
    )
  );
-- No new public asset bucket, no new policies granting broader reads/writes.
-- Existing trips RLS restricts SELECT to authorized travelers and UPDATE
-- to owners; existing photo policies restrict trip-folder access to those
-- same travelers and upload/delete to the current user's own subfolder.

