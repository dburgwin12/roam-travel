alter table public.trip_accommodations
add column beds integer check (beds is null or beds between 0 and 200),
add column booked_guests integer check (booked_guests is null or booked_guests between 1 and 200),
add column check_in_time time,
add column check_out_time time;
