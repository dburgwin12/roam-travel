# Group accommodation workflow

The first release uses **manual accommodation entry plus an Airbnb listing link**. It does not connect to Airbnb accounts or claim to import booking information automatically.

## Suggested workflow

1. A trip member enters the Airbnb URL and property details.
2. Roam stores the entry as `suggested`.
3. Organizers review the suggestion and mark it `confirmed` or `rejected`.
4. All authenticated members of the trip can view the shared accommodation.

## Permissions

- Members: read accommodations and submit suggestions.
- Owner and co-organizers: read, suggest, edit, confirm, reject, and remove.
- Outsiders: no access.
- At most one confirmed accommodation per trip (enforced by a partial unique index).
- Trip ID and creator cannot be reassigned after insertion.

## Privacy

Do not store door codes, booking passwords, or sensitive reservation credentials in the shared notes field. We will design separate restricted storage for those details if needed.

## Future work

- Accommodation cards and suggestion form in the authenticated trip dashboard.
- Confirmed property display on the home screen.
- Comparison and voting on accommodation proposals.
- Integration tests for role boundaries.
- Optional listing metadata import, only through permitted methods.

Database migration `add_group_accommodation_suggestions` was applied to the Roam Supabase project. RLS is enabled and security advisors returned zero findings.
