alter table public.itinerary_items add column menu_url text constraint itinerary_items_menu_url_https check (menu_url is null or (length(menu_url) <= 2048 and menu_url ~ '^https://[^[:space:]@]+$'));
