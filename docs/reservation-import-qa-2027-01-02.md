# Reservation and listing import regression QA

The original form's example placeholder could be mistaken for a real result, and the first parser expected manually formatted labels. This revision removes the sample values and provides a review summary with field sources. It adds native page text parsing, optional local English screenshot OCR, an explicit booking-year control, separately tracked booked guests vs maximum capacity, bed count, arrival/departure times, and the activity price qualifier.

The OCR engine and language data are built as local static files from pinned dependencies. Screenshots and their recognized text stay on the user's device; only reviewed form fields can be saved to the private trip. No private reservation URL is fetched, stored or sent to any provider. The source text or screenshot may not provide an actual price or year; unknown fields stay blank and dollar-currency assumptions are surfaced for review.

## Test observations

- Locally recognized four user-supplied reservation screenshot sections and then repeated the screenshot import in the deployed browser and checked the exact total, both dates and both local times, booking guest count, and address against the supplied evidence. All matched when the booking year and currency context were specified. Maximum capacity was not inferred from booked guests. No private inputs, coordinates, addresses, reservation links, screenshots or amount are included in this public repository.
- Compared four additional public Airbnb listing heading layouts (including a villa with decimal bath count, and apartments with separate beds/bedrooms) with the native parser. All four matched name, city, maximum capacity, bedrooms, beds and baths; no booking amount was invented. A separate listing-preview format with room counts and the property name on another line passed too. These are pasted/public metadata tests, not automatic Airbnb crawling.
- [Excursion provider comparison](provider-import-qa-2027-01-02.md): three Trip.com public products parsed with matching facts; sold-out listing refused; Viator, GetYourGuide and Klook use copied details or screenshots.
- Bare currency symbols require explicit review of the current currency selection. A missing year isn't guessed, and known trip dates and supplied weekday are checked.

The authenticated preview also imported the supplied listing preview on top of the recognized reservation fields without overwriting the private address or total; the disposable form was canceled, not saved. Another provider's copied excursion details populated name, location, duration and left absent price blank. The first two direct Trip.com requests from Vercel returned its fallback response despite successful public page structure parsing in development, so production-runtime URL importing remains subject to connectivity and source availability. The account owner's existing trip and saved records are not changed by this QA. Production remains unapproved.

## Weather

Home includes destination geocoding plus live current conditions and a seven-day forecast sourced from [Open-Meteo](https://open-meteo.com/). The free noncommercial API uses no key; location resolution requires an unambiguous city and optional country. Current weather and forecast are reported in Fahrenheit with source attribution. Trip days are highlighted only when in the forecast; far-away dates clearly say there is no travel-date forecast yet. Seven automated weather checks and a live Cartagena geocoding/forecast request passed.
