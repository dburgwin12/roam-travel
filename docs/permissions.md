# Roam group permissions

## Rules

- **Owner**: The user referenced by `trips.owner_id`. Controls destination, dates, official accommodation details (when added), membership and role changes, and activity approval.
- **Co-organizer**: A member whose `trip_members.role` is `co_organizer`. Can approve or reject suggested activities. Cannot change member roles or trip ownership.
- **Member**: Can read trips they joined, suggest activities, and vote. Cannot approve an activity or edit the main trip.

## Activity workflow

1. An authenticated trip participant submits an `itinerary_items` row with `status = suggested`.
2. Other participants vote `yes`, `maybe`, or `no` in `experience_votes`.
3. Owner or co-organizer changes status to `approved` or `rejected`.
4. A database trigger records who reviewed it and when.

The official itinerary should show **approved** activities. Suggested and rejected activities are shown separately.

## Home screen

`getMyTrips` fetches trips owned by the user and trips they have joined. Once a secure invitation acceptance flow inserts their membership, the shared trip appears on their home screen.

## Remaining work

- Supabase Auth UI, profile creation, and session management.
- Secure invitation tokens and acceptance flow. Do **not** allow arbitrary users to self-enroll.
- Actual trip dashboard and activity voting components.
- Organizer-managed accommodation details and personal tickets.
- End-to-end permission tests using multiple real authenticated users.

## Security

All authorization is enforced with Supabase RLS; client-side role checks are only for UI convenience. Do not use a service-role key in browser code. The database schema and policies are deployed to the dedicated Roam Supabase project. The security advisor returned zero findings after this update.
