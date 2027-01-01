# Roam QA results — 2027-01-01 UTC

## Scope and build

- Dedicated Roam project only.
- Feature branch: `feat/roam-foundation`.
- Tested commit: `bced30e7d2fa94171696c1472b43ddaf04d6ab8e`.
- Vercel preview deployment: `dpl_8xBoct9dnhG1DToUzBBkw8Xxi3bz`, Ready.
- Local lint (three pre-existing warnings, no errors), TypeScript and Next.js production build passed. Vercel build passed.

## Actual hosted browser tests

Four disposable, separately authenticated accounts were created through Supabase's official Admin Users interface with auto-confirm enabled. Each signed in using the real preview's password form. All data below was synthetic.

| Scenario | Result |
| --- | --- |
| Owner sign-in, empty dashboard, trip creation, edit destination and dates, persisted dashboard | Pass |
| Owner creates two email-bound invitation links | Pass |
| Wrong account sign-in from invitation link returns to the same invitation and cannot join | Pass |
| Outsider direct trip URL denied; home shows no shared trip | Pass |
| Member authenticates via correct invitation, joins and sees the same trip on Home | Pass |
| Member cannot see owner settings, role controls, invitation controls, approval or accommodation confirmation | Pass |
| Member submits activity; Yes, Maybe and No each persist with visible vote count and selection | Pass |
| Member suggests an accommodation; other travelers see the suggestion | Pass |
| Member adds private flight and shared ticket; owner and second traveler see shared ticket but not private flight | Pass |
| Owner promotes second member to co-organizer; role persists across separate sessions | Pass |
| Co-organizer may approve and reject suggestions and confirm lodging; cannot see owner settings, membership or invitation controls | Pass |
| A second accommodation cannot be confirmed while the first remains confirmed | Pass |
| Owner removes member, member cannot replay old invitation, direct trip URL denied and trip disappears from Home | Pass |

The live database also passed the transaction-scoped tests in `supabase/tests`, including expired/revoked invitations, confirmed-email requirement, membership and table boundaries, and approval auditing. Supabase security advisor returned no findings. A final database read verified all four QA accounts, their trip, invitations, itinerary items and bookings were removed. No actual travel reservations or payments were made.

## Remaining release gates

- Real email confirmation delivery is **not verified**. The four accounts were admin-confirmed specifically to test the signed-in workflows without emailing real people. The Supabase default SMTP service is limited to approved organization email addresses; custom SMTP is currently disabled. A public signup attempted with reserved example addresses was rejected as invalid rather than sending email. See [Supabase SMTP documentation](https://supabase.com/docs/guides/auth/auth-smtp).
- The exact tested preview host and stable feature-branch alias now have allowed `/auth/callback` redirect entries, including the scoped invitation return query. The production Site URL remains unchanged pending release approval. After a separate Roam email sender is configured, test a fresh controlled real email end to end: message arrival, confirmation link, callback, sign-in and invitation acceptance.
- Actual phone/device rendering was not tested in this desktop browser run.
- This report verifies the implemented group-trip workflows, not future integrations such as live flight/weather, expense settlement, group chat or push notifications.
- No merge to main or production promotion. Release approval remains with David.
