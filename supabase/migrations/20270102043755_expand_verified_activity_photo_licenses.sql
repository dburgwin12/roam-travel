-- Accept additional explicitly verified Commons Creative Commons attribution licenses.
alter table public.itinerary_items add constraint itinerary_items_photo_attribution_licensed check (photo_attribution is null or (image_path is not null and jsonb_typeof(photo_attribution)='object' and octet_length(photo_attribution::text)<=2500 and photo_attribution ?& array['title','artist','license','source','licenseUrl'] and photo_attribution->>'license' in ('Public domain','CC0','CC BY 2.0','CC BY 2.5','CC BY 3.0','CC BY 4.0','CC BY-SA 2.0','CC BY-SA 2.5','CC BY-SA 3.0','CC BY-SA 4.0') and photo_attribution->>'source' like 'https://commons.wikimedia.org/wiki/File:%'));
alter table public.itinerary_items drop constraint itinerary_items_check1;

