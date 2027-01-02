# Deterministic travel imports (preview)

Roam's signed-in dashboard and trip workspace now use the photo-led travel design with Home, Stay, Plans, Money, Chat, and Crew navigation. Actual records are displayed; empty trips do not show invented booking or expense data.

## Stays

- Enter an Airbnb public listing URL or private reservation/share URL.
- Public listing IDs are normalized and saved as links. Reservation links are recognized and can be opened by the traveler, but are not saved or fetched; they can contain access tokens and require Airbnb authentication.
- Paste copied booking or listing text, load a local .txt file, select up to six screenshots, or import a saved PDF. On-device OCR and deterministic parsing extract native page labels, name, location, date/time, total, currency, bedrooms, beds, bathrooms, booked guests and explicit maximum guest capacity. Booked guest count is not treated as maximum capacity. Review all fields. Unavailable or ambiguous currency/dates remain for manual entry.
- Upload a photo you are authorized to share. Roam re-encodes photos to remove EXIF metadata; private storage requires an authenticated member of that trip.
- Organizer confirmation remains separate from a suggestion. Pending suggestions can be edited by their creator; only organizers may confirm or approve.

## Activities

Enter a public URL or paste the activity description or confirmation. An English Wikipedia article supports deterministic title and attributed short description import through its official API. Trip.com public US activity pages can import explicit product facts from their published structured metadata; price qualifiers (starting from, exact, estimate) are preserved. Generic and restricted provider links are saved, but do not trigger scraping. Prices (per-person, group total, or unspecified), location, duration, description, date and photos can be filled from pasted details or entered manually. Provider-specific live prices and proprietary imagery require separately authorized provider integration. Licensed public images and reviewable embedded PDF photos are supported as described below. No AI or paid service is used.

## Privacy

Never paste passwords, door codes or confirmation tokens into shared fields. Screenshot OCR assets are served from the app itself; screenshot and raw booking text stay in the browser, private URLs are discarded, and nothing is saved until the traveler reviews and submits. Uploaded images are downloaded with the signed-in user's access token instead of generating public URLs. Existing database role policies remain in effect with narrowly scoped pending-suggestion editing.

### PDF and licensed photos
- Select a saved listing or booking PDF (up to 20 MB and 12 pages). The local PDF.js worker reads text; image-only pages use the existing local OCR engine. No PDF bytes or raw booking text are uploaded.
- A reservation link opens only in the traveler's browser, never fetched or stored. A public Airbnb listing link can be retained on the shared stay. Price and dates from a listing are not assumed to be actual reservation costs or dates.
- A suitable embedded PDF photo is preselected for a new item. The traveler can replace or remove it before saving, or edit the cover later. The selected photo alone is re-encoded and stored privately on Save.
- The official Wikipedia and Wikimedia Commons APIs can supply a licensed public-domain, CC0, CC BY 4.0 or CC BY-SA 4.0 activity image. Roam checks its source, author and license, imports only verified raster photos, and persists attribution. Other providers' photos still require authorized integration or manual upload.

### Faster screenshot imports and qualified occupancy
The import area accepts drag-and-drop or browsing for one PDF or up to six screenshots, and supports pasted screenshots. New image batches replace the previous OCR source text rather than mixing stale OCR into the new import; existing reviewed booking fields remain editable. OCR hyphens or missing separators in native Airbnb room rows are recognized; decimal bath counts are preserved even on separate lines. A listing reading “16+ guests” is stored as a numeric lower bound plus qualifier, shown as 16+ rather than an exact maximum. A booked guest count is still independent.
If Trip.com returns a normal literal HTTPS redirect to its published WWW alternate for the exact same product, the importer can follow it once, with independent host/DNS/TLS validation and matching final-host product metadata. Redirects involving access pages, parameters, different products or other hosts are not followed. Actual deployment outcome is verified separately from development-network metadata parsing.
