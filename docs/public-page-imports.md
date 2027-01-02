# Public activity link extraction — source coverage and QA, Jan 2, 2027

This adds the independent first-party public-page extraction route `/api/import/public-page` and registered parsers. It is separate from licensed commercial partner APIs and the existing Trip.com/Wikipedia paths. It does not promise universal travel-site scraping.

## Policy and implementation

* URL registry validates literal exact hosts and activity paths, no credentials, ports, encoded paths, query parameters, fragments, arbitrary targets or redirects. The client uses its normal sanitized link classification before routing. No third-party scraper, proxy service or AI.
* The POST route verifies same origin and signed-in Supabase user, bounds incoming body, pins public IPv4 DNS results to the TLS connection, rejects non-public addresses, preserves certificate checking, omits cookies/referrer on upstream GET, and bounds upstream size and time. Non-200 errors are not retried or bypassed. Only selected fields are returned. The original link remains available in the review form; nothing is automatically saved.
* Page identity must match `og:url`; visible activity heading must independently match metadata. Recognizes specific official templates, matching location, numeric duration ranges, and provider source. A reusable JSON-LD reader accepts a unique explicit activity entity with matching page and title; an explicit single/aggregate matched offer with price/currency is required to prefill price, never inferred from ads, multiple offers or sold-out listings.
* No explicit activity fee is not proof that an excursion is free. Unknown prices and unclear durations are omitted. Uploaded photos and existing Wikimedia licensed assets remain available, but no third-party page image, logos, or marketing prose is copied. User can review and edit everything.

## Permissions checked

* [U.S. National Park Service disclaimer](https://www.nps.gov/disclaimer.htm/index.htm) and [NPS copyright guidance](https://www.nps.gov/subjects/nationalregister/national-register-content-and-copyright.htm): government-produced content is generally public-domain with third-party exceptions. [robots.txt](https://www.nps.gov/robots.txt) retrieved; `/thingstodo/<slug>.htm` not disallowed. Facts-only and source acknowledgement, no third-party images.
* [New Zealand Department of Conservation copyright](https://www.doc.govt.nz/footer-links/copyright): site material is Crown Copyright with reuse under CC BY 4.0 unless otherwise specified; credit Department of Conservation (NZ). [robots.txt](https://www.doc.govt.nz/robots.txt) retrieved; registered track pages not disallowed. Source and license retained.
* Before expanding, review provider terms and robots, verify public source semantics, add exact host/path and independent page match, compare actual returned fields against multiple public pages from distinct destinations. Do not route denied requests through alternative egress, a challenge solver, or disguised fingerprints. If policy changes, disable that provider.

## Live retrieval/parser comparison (one GET per source, authentic HTML)

The following responses were retrieved in the development environment from public activity URLs, then parsed by `parsePublicActivityPage`. Reviewed the actual published field labels and matched results. No production or signed-in browser claim.

| Public activity | HTTP result | Parsed title / duration / location |
|---|---:|---|
| [Mammoth Cave, Kentucky](https://www.nps.gov/thingstodo/cave-tours.htm) | 200 | Cave Tours; 1–6 hr; Mammoth Cave Visitor Center, Mammoth Cave National Park |
| [Kīpukapuaulu, Hawaiʻi](https://www.nps.gov/thingstodo/hike-kipukapuaulu.htm) | 200 | Kīpukapuaulu Trail; 60–90 min; Kipukapuaulu Trailhead, Hawaiʻi Volcanoes National Park |
| [Yellowstone, Wyoming](https://www.nps.gov/thingstodo/yell-trail-observation-point.htm) | 200 | Observation Point Trail; 1–3 hr; Upper Geyser Basin, Yellowstone National Park |
| [Tongariro, New Zealand](https://www.doc.govt.nz/parks-and-recreation/places-to-go/central-north-island/places/tongariro-national-park/things-to-do/tracks/tongariro-alpine-crossing/) | 200 | Tongariro Alpine Crossing; 7–8 hr; Tongariro National Park, Central North Island, New Zealand |
| [Grand Canyon theater, Arizona](https://www.nps.gov/thingstodo/grca-films-in-vc-theater.htm) | 500 | Correctly refused error HTML |
| [Yosemite hiking, California](https://www.nps.gov/thingstodo/hiking-in-yosemite.htm) | 500 | Error page; no valid activity data |

Four of six sampled pages succeeded from this environment (4/4 successful HTTP page responses matched). The price and image fields were intentionally not filled on these examples. This is a sample from two official providers, not a claim of coverage of most commercial excursion websites. GetYourGuide, Viator (without partner credentials), Klook and Airbnb remain unsupported by this scraper. The existing PDF/screenshot/text fallback stays intact.

## Automated checks

New tests cover exact host/path scope, fake access-denied page, wrong page identity, commented/script-injected headings, duplicate metadata, ambiguous durations, explicitly matching JSON-LD offers, duplicate/mismatched/sold-out offers, correct currency and starting price. Full source checkout regression suite and typecheck were run, along with ESLint on the changed files.

Authenticated deployed API/UI testing remains required before release. The local Node direct HTTPS transport and deployment may differ from development-environment curl; do not count a direct-link import as verified on Roam until the actual signed-in UI autofills and accurately marks missing information.
