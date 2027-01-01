# Roam database (Supabase)

Project: `roam-travel` (US East, Ohio). Database schema applied through the connected Supabase management API in migrations `create_roam_core_schema` and `harden_roam_security_policies`.

## Tables

- `profiles`: user-owned display name and avatar; `id` references `auth.users`.
- `trips`: trip owner, title, destination, dates.
- `trip_members`: one membership per user per trip, owner/member role.
- `experiences`: catalog, categories, location, price, publication status.
- `itinerary_items`: trip activities, dates, notes, creator.
- `experience_votes`: one yes/no vote per user per itinerary item.

All tables have RLS enabled. Published experiences are publicly readable; private trip and itinerary data are restricted by owner or membership policies. Only users can edit their own profiles. The database also restricts API execution of the auto-RLS helper function.

## Implementation notes

- Use Supabase Auth and a user-owned profile row after sign-up.
- Trip owners are authorized by `trips.owner_id`; owner membership rows are optional and do not determine ownership.
- Group invitations and join flows are **not yet implemented**. Membership creation is currently restricted to owners and will require a verified invitation flow before release.
- Never expose secret/service-role keys in the browser. Use a Supabase publishable key in `NEXT_PUBLIC_` variables.
- Do not assume the initial schema's policies have been integration-tested with multiple authenticated users. Add tests for cross-user reads and writes before production.
- Supabase security advisor returned no findings after hardening.

## Next

Add authentication UI and SSR session handling, implement trip CRUD and itinerary persistence, then build secure invitation and group voting flows. Keep UI components small and clearly named.

## Current migration history and testing

The original hosted migration SQL is recorded under `supabase/migrations/`. This replaces the initial planning status above: current Roam has profiles, trips, memberships, experiences, itinerary suggestions, votes, accommodation suggestions, email-bound invitations and personal bookings. Use the migrations in order; the hosted project already contains their corresponding versions. `supabase/tests/` contains transaction-scoped regression checks. No test data is retained.
