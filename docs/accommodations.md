# Group accommodation workflow

The preview supports rich accommodation cards, public Airbnb listing links, and deterministic import of user-provided confirmation text. Private reservation URLs are recognized but never fetched or saved. See [travel imports](travel-imports.md).

## Suggested workflow

1. A trip member enters the Airbnb listing or reservation URL and property details, optionally importing pasted confirmation text and uploading a photo.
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

- Accommodation proposal voting beyond organizer confirmation.
- Provider-specific listing metadata import only through authorized APIs.
- Separate accounting for booking payments and installments.

Database migration `add_group_accommodation_suggestions` was applied to the Roam Supabase project. RLS is enabled and security advisors returned zero findings.
