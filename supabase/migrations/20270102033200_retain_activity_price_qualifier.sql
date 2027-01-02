alter table public.itinerary_items add column price_qualifier text not null default 'estimate' check (price_qualifier in ('estimate','from','exact'));
