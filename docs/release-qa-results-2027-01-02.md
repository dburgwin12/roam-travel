# Roam release-readiness QA — January 2, 2027

**Status: preview verification complete; production launch not approved.** Tested application revision: `99c139e452f0429bb4e55a312bb2b34c4d8df765`. The following are observed results, not a claim that every device or email provider behaves identically.

## Results

| Check | Result |
| --- | --- |
| Vercel feature preview | Ready; deployed application loaded and tested |
| TypeScript, lint, Next.js local build | Passed (two existing image lint warnings) |
| Auth redirect unit tests | 3/3 passed |
| Four-account role workflows | Previously passed; owner, co-organizer, member, outsider tested using separate accounts |
| Supabase permission regression | Passed again, including owner/co-organizer boundaries, member votes, organizer approval, lodging confirmation, private/shared bookings, outsider isolation, removal and re-invitation |
| Invitation expiry and revocation regression | Passed again; expired/revoked invitations cannot be viewed or accepted |
| Real signup email | Approved branded confirmation arrived in Gmail Inbox; link led to intended invitation and joining succeeded |
| Password recovery | Real reset email arrived; mismatched password rejected; update succeeded; old password rejected; new password authenticated and returned to invitation |
| Recovery callback error | Missing-code callback showed recovery guidance and preserved the intended invitation |
| Responsive layout | Landing tested at nominal 320, 375, 390, 430 and 768 px widths with no horizontal overflow; login/forgot password, dashboard and trip tested at narrow widths |
| Mobile-width group workflows | Fresh signup, email confirmation, invitation acceptance, dashboard, suggestion, voting and organizer approval all observed at narrow widths |
| Supabase security advisor | No findings returned at final check |
| QA cleanup | Temporary trip, invitation, memberships, auth accounts and profiles verified absent; temporary callback allowance removed |

Prior detailed evidence: [four-account QA](qa-results-2027-01-01.md), [email QA](email-qa-results-2027-01-02.md).

## Email and mobile caveats

Earlier confirmation and recovery samples reached Gmail Spam; the final branded confirmation reached Inbox with authenticated delivery. Inbox placement remains provider-dependent. Password recovery still uses the default recovery email template. The test used a controlled browser session and narrow embedded viewports on a separate protected QA deployment of the same application revision (only a static viewport harness was added). Actual physical phone, touch keyboard, separate-browser/device confirmation and reset-link expiration by time were not verified.

## Release gate

The feature preview is protected and is not the public traveler-facing production site. Before inviting real travelers, obtain explicit production release approval, decide repository visibility, set the final production callback/site URL, and smoke-test signup, login, invitation and recovery on the production hostname. Keep Supabase and deployment resources separate from all unrelated projects. No production promotion or main merge was performed by this QA effort.
