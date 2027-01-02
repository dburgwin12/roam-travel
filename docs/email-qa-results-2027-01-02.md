# Roam email and invitation QA — 2027-01-02 (UTC)

## Verified

- Dedicated Brevo SMTP credential configured in Roam's Supabase Auth settings. No credentials are stored in this repository.
- Browser without Vercel authentication reached Vercel's login screen from the bare feature-branch URL. This is a separate preview protection gate; it was not disabled. Testing proceeded using authorized temporary preview access.
- Two separate disposable accounts were registered on the deployed feature preview using controlled non-team mailbox aliases. Both actual confirmation emails arrived at Gmail; both were classified as spam. SPF, DKIM, and DMARC passed for the provider-rewritten sender on the first message.
- Following the first email confirmation link returned to Roam Home and established an authenticated session. The account created a test group trip and an email-bound invitation for the second account.
- The second account signed up from the invitation, received and followed a real confirmation link, returned to the original invitation, joined as member, and saw the joined trip on Home. Both email addresses were confirmed in Supabase.
- Signed out both test accounts, deleted both and the exact temporary trip, and confirmed zero remaining matching accounts, trip, membership rows, or invitation.

## Remaining before general release

- Gmail inbox placement/reputation remains unverified: both controlled messages landed in Spam despite authentication passing. A separately authenticated sender domain may improve deliverability; do not represent that as guaranteed or purchase a domain without approval. For initial controlled use, tell travelers to check Spam.
- A branded confirmation email was drafted but not saved; exact wording awaits approval. Existing default confirmation template and same-browser link exchange worked. Provider click tracking rewrote the link but did not break either tested flow; a distinct email-client/different-browser PKCE check remains outstanding.
- Self-service password recovery still needs an implemented request/update flow and actual end-to-end verification. Mobile device rendering and clean public traveler access are not verified.
- No production merge or promotion. KitchenXP was not modified.

This report supplements the January 1 group-permission QA report. It contains no test account addresses, private invitation links, credentials, or deployment-sharing tokens.
