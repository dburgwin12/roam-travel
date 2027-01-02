# Reservation and listing import regression QA

The original form's example placeholder could be mistaken for a real result, and the first parser expected manually formatted labels. This revision removes the sample values and provides a review summary with field sources. It adds native page text parsing, optional local English screenshot OCR, an explicit booking-year control, separately tracked booked guests vs maximum capacity, bed count, arrival/departure times, and the activity price qualifier.

The OCR engine and language data are built as local static files from pinned dependencies. Screenshots and their recognized text stay on the user's device; only reviewed form fields can be saved to the private trip. No private reservation URL is fetched, stored or sent to any provider. The source text or screenshot may not provide an actual price or year; unknown fields stay blank and dollar-currency assumptions are surfaced for review.

## Test observations

- Locally recognized four user-supplied reservation screenshot sections and checked the exact total, both dates and both local times, booking guest count, and address against the supplied evidence. All matched when the booking year and currency context were specified. Maximum capacity was not inferred from booked guests. No private inputs, coordinates, addresses, reservation links, screenshots or amount are included in this public repository.
- Compared four additional public Airbnb listing heading layouts (including a villa with decimal bath count, and apartments with separate beds/bedrooms) with the native parser. All four matched name, city, maximum capacity, bedrooms, beds and baths; no booking amount was invented. A separate listing-preview format with room counts and the property name on another line passed too. These are pasted/public metadata tests, not automatic Airbnb crawling.
- [Excursion provider comparison](provider-import-qa-2027-01-02.md): three Trip.com public products parsed with matching facts; sold-out listing refused; Viator, GetYourGuide and Klook use copied details or screenshots.
- Bare currency symbols require explicit review of the current currency selection. A missing year isn't guessed, and known trip dates and supplied weekday are checked.

The account owner's existing trip and saved records are not changed by this QA. Production remains unapproved.
