# Roam end-to-end QA checklist

## Supabase Auth configuration

In Supabase Dashboard > Authentication > URL Configuration, set the Site URL to the deployed Roam domain once production is selected. Add the exact preview domain and its `/auth/callback` path to the Redirect URLs allowlist for testing. Avoid wildcard redirect rules in production.

## Multi-account tests (required before launch)

Use four verified accounts: owner, co-organizer, member, and outsider. Do not reuse real travelers' credentials or send test passwords in chat.

1. Sign up with each account, confirm email, and sign in.
2. Owner creates a trip and edits its title, destination, and dates.
3. Owner invites a member by email. Wrong email and unconfirmed email must be denied. Correct verified account joins via link.
4. Member sees joined trip on dashboard. Outsider cannot read the trip.
5. Owner promotes one member to co-organizer; ordinary member cannot change roles.
6. Member suggests an activity. Members vote yes/maybe/no. Only organizer can approve/reject.
7. Member suggests Airbnb listing. Only organizers can confirm it; at most one confirmed property.
8. Member adds a private ticket. Other members cannot read it. Sharing makes it visible to members only.
9. Removed member cannot view private trip data or delete earlier votes/activities.
10. Check error and empty states on mobile and desktop.

## Current status

Schema and RLS migrations have been applied, and security advisor returned no findings. This is not a substitute for the four-account integration test. Email invitations currently generate a link for manual sharing, not an automatic email. Listing metadata import and booking confirmations are not automated. Do not merge into main until QA passes.

## 2027-01-01 QA: database authorization

The hosted **Roam** database was tested with synthetic fixtures inside rolled-back transactions. No real traveler accounts or records were created.

- Fixed mutually recursive `trips` and `trip_members` policies. A request under the authenticated role initially failed with PostgreSQL `42P17`; after the fixes, dashboard/trip reads and membership inserts succeed.
- `supabase/tests/roam_permissions.sql` passed: profile creation trigger, owner creation and edit, invited verified member join, co-organizer promotion, yes/maybe/no voting, approval audit, accommodation confirmation and single confirmed property, personal booking sharing, outsider isolation, removal and invitation replay prevention, and explicit re-invitation.
- `supabase/tests/roam_invitation_expiration.sql` passed: expired and revoked links cannot be viewed or accepted by their original recipients.
- Authenticated role/claim simulation is not an end-to-end login test. The hosted email delivery, four real browser sessions, and production release remain separate gates.
- For login-capable QA accounts, use Supabase Auth's admin Create User action with confirmed synthetic addresses (never real friends), then sign in through the preview. Do not disable email confirmation or expose a service-role key. Test actual confirmation email separately using a controlled inbox and an exact allowed callback URL.

The `supabase/migrations` directory preserves the SQL from the hosted migration history, including the authorization fixes. The two SQL QA scripts intentionally roll back all fixtures.
