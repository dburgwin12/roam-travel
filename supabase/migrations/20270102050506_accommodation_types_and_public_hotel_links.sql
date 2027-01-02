-- General accommodation type and room count. Existing Airbnb stays remain
-- Airbnb, and hotel rooms booked are distinct from bedrooms and max capacity.
alter table public.trip_accommodations
  add column accommodation_type text not null default 'airbnb'
    check (accommodation_type in ('airbnb','hotel','other')),
  add column room_count integer check (room_count is null or room_count between 1 and 200);

-- Only safe public property routes or a manually supplied HTTPS property
-- homepage may be stored. No query, fragment, credential, percent escapes,
-- or arbitrary provider booking/reservation paths. Existing legacy rows
-- are not mutated; NOT VALID still enforces all future inserts/updates.
alter table public.trip_accommodations drop constraint valid_listing_url,
  add constraint valid_listing_url check (
    listing_url is null or (
      char_length(listing_url)<=2048 and listing_url !~ '[[:space:]?#@%\\]'
      and (
        (accommodation_type='airbnb' and listing_url ~* '^https://www\.airbnb\.(com|ca|co\.uk|com\.au|co\.nz|fr|de|es|it|pt|nl|ie|at|ch|be|dk|no|se|fi|pl|com\.mx|mx|com\.br|co\.in|jp|co\.kr|com\.sg)/rooms/[0-9]{1,25}$')
        or (accommodation_type in ('hotel','other') and (
          listing_url ~* '^https://(www\.)?booking\.com/hotel/[a-z]{2}/[a-z0-9][a-z0-9._-]{0,180}\.html$'
          or listing_url ~* '^https://(www\.)?marriott\.com/[a-z]{2}(-[a-z]{2})?/hotels/[a-z0-9][a-z0-9-]{2,180}/overview/?$'
          or listing_url ~* '^https://(www\.)?hilton\.com/[a-z]{2}(-[a-z]{2})?/hotels/[a-z0-9][a-z0-9-]{2,180}/?$'
          or listing_url ~* '^https://(www\.)?hyatt\.com/[a-z]{2}(-[a-z]{2})?/hotel/[a-z0-9-]{2,60}/[a-z0-9][a-z0-9-]{2,180}/[a-z0-9-]{2,20}/?$'
          or listing_url ~* '^https://(www\.)?ihg\.com/[a-z0-9-]{2,60}/hotels/[a-z]{2}/[a-z]{2}/[a-z0-9-]{2,100}/[a-z0-9-]{2,20}/hoteldetail/?$'
          or listing_url ~* '^https://(www\.)?(expedia|hotels)\.com/[a-z0-9][a-z0-9.-]{1,200}\.h[0-9]{1,20}\.hotel-information/?$'
          or listing_url ~* '^https://(www\.)?hotels\.com/ho[0-9]{1,20}(/[a-z0-9][a-z0-9-]{1,180})?/?$'
          or listing_url ~* '^https://((www|us)\.)?trip\.com/hotels/[a-z0-9-]{2,100}-hotel-detail-[0-9]{1,20}(/[a-z0-9][a-z0-9-]{1,180})?/?$'
          or listing_url ~* '^https://(www\.)?agoda\.com/[a-z0-9][a-z0-9-]{1,180}/hotel/[a-z0-9][a-z0-9-]{1,180}\.html$'
          or (
            listing_url ~* '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}/$'
            and listing_url !~* '\.(localhost|local|internal|lan|home|test|invalid|example)/$'
            and listing_url !~* '://([^/]+\.)?(localhost|localdomain|localtest)(\.|/)'
            and listing_url !~* '://(secure|account|auth|login|bookings?|reservations?|confirmation|checkout|admin|private)\.'
            and listing_url !~* '://[^/]*(airbnb|abnb\.me)'
            and listing_url !~* '://([^/]+\.)?(booking|marriott|hilton|hyatt|ihg|expedia|hotels|trip|agoda)\.com/$'
          )
        ))
      )
    )
  ) not valid;
