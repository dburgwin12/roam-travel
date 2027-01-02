# Deterministic travel imports (preview)

Roam's signed-in dashboard and trip workspace now use the photo-led travel design with Home, Stay, Plans, and Crew navigation. Actual records are displayed; empty trips do not show invented booking or expense data.

## Stays

- Enter an Airbnb public listing URL or private reservation/share URL.
- Public listing IDs are normalized and saved as links. Reservation links are recognized, but not saved or fetched; they can contain access tokens and require Airbnb authentication.
- Paste copied booking or listing text, load a local .txt file, or select up to six screenshots. On-device OCR and deterministic parsing extract native page labels, name, location, date/time, total, currency, bedrooms, beds, bathrooms, booked guests and explicit maximum guest capacity. Booked guest count is not treated as maximum capacity. Review all fields. Unavailable or ambiguous currency/dates remain for manual entry.
- Upload a photo you are authorized to share. Roam re-encodes photos to remove EXIF metadata; private storage requires an authenticated member of that trip.
- Organizer confirmation remains separate from a suggestion. Pending suggestions can be edited by their creator; only organizers may confirm or approve.

## Activities

Enter a public URL or paste the activity description or confirmation. An English Wikipedia article supports deterministic title and attributed short description import through its official API. Trip.com public US activity pages can import explicit product facts from their published structured metadata; price qualifiers (starting from, exact, estimate) are preserved. Generic and restricted provider links are saved, but do not trigger scraping. Prices (per-person, group total, or unspecified), location, duration, description, date and photos can be filled from pasted details or entered manually. Provider-specific live prices and imagery require separately authorized provider integration. No AI or paid service is used.

## Privacy

Never paste passwords, door codes or confirmation tokens into shared fields. Screenshot OCR assets are served from the app itself; screenshot and raw booking text stay in the browser, private URLs are discarded, and nothing is saved until the traveler reviews and submits. Uploaded images are downloaded with the signed-in user's access token instead of generating public URLs. Existing database role policies remain in effect with narrowly scoped pending-suggestion editing.
