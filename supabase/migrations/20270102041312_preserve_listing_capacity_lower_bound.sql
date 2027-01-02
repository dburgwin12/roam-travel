-- Preserve provider listing capacity qualifiers (e.g. 16+ is not an exact maximum).
alter table public.trip_accommodations add column guest_capacity_at_least boolean not null default false,
  add constraint accommodation_capacity_qualifier_requires_value check (not guest_capacity_at_least or guest_capacity is not null);

