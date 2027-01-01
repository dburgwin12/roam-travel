# Roam deployment checklist

## Implemented in feature branch

- Supabase Auth email/password sign-up and sign-in screens.
- Automatic profile creation on sign-up.
- Dashboard to create and list owned/joined trips.
- Trip detail UI for activity suggestions, yes/maybe/no voting, and organizer approval.
- Accommodation suggestion and organizer confirmation UI.
- Dedicated Supabase publishable key support.

## Deployment blocker

Vercel rejected automatic GitHub linking with `repo_no_access`. Connect the `dburgwin12` GitHub account to Vercel and grant Vercel's GitHub app access to `dburgwin12/roam-travel`; then retry project import. This is a Vercel Git integration permission issue, not a GitHub API write-access issue.

## Remaining before release

- Build, lint, and type-check in CI and fix any failures.
- Test login, email confirmation, session persistence, and password recovery.
- Build secure invite-token issuance and acceptance; ensure no self-enrollment.
- Add member management and role changes to the UI.
- Build trip settings and organizer-only official lodging details.
- Add accommodation comparisons and votes.
- Add personal tickets/flights with appropriate privacy policies.
- Test RLS with multiple authenticated accounts (owner, co-organizer, member, outsider).
- Verify production deployment and Supabase Auth redirect URLs.

Do not merge into `main` or invite real travelers until these tests are complete.
