alter table public.itinerary_items add column price_basis text not null default 'unspecified' check (price_basis in ('unspecified','per_person','total'));
