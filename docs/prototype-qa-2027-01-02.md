# Roam prototype-style preview QA

The feature preview was deployed and the signed-in dashboard and trip workspace were exercised in a real browser with two disposable authenticated accounts. No production promotion or AI service was used.

## Observed end-to-end
- Created a dated Cartagena trip through the redesigned dashboard; the trip and dates appeared correctly.
- Recognized a private sample Airbnb reservation URL and imported pasted confirmation details; no raw confirmation or private reservation URL is stored.
- Uploaded a generated test image, saved the accommodation, rendered the private photo, edited the price and saved a normalized public Airbnb listing link.
- Confirmed the stay and displayed it on Home. Imported Rosario Islands metadata using Wikipedia's official API; added pasted excursion details, price, duration and date.
- Saved an activity, cast a vote, approved it, and verified both cards and totals after reloading.
- A separate signed-in outsider was denied access. Joining with an email-bound invitation enabled visibility of the shared cards and photo. A member could submit and edit their pending suggestion but could not review or edit the organizer-approved activity.
- Confirmed all disposable users, trip, memberships, invitations and photo objects were removed. Existing real accounts and trips were not modified.
- Database permission regression passed and local build/typecheck/lint (two existing image warnings) and import/auth unit tests passed.

A subsequent refinement preserves explicit price basis, refuses ambiguous amount/currency imports, does not equate booked guest count with maximum capacity, and uses an actual Cartagena street photo. No paid services. Physical phone testing and broad third-party provider integrations are not claimed.

## Photo credit
Cartagena street photograph: [Streetsofcartagena.jpg](https://commons.wikimedia.org/wiki/File:Streetsofcartagena.jpg), Cbrough, released into the public domain by the creator. Resized for the website.
